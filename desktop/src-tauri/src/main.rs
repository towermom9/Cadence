#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, RunEvent, Url, WindowEvent,
};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

struct RuntimeGuard(Arc<Mutex<Option<Child>>>);

fn resolve_portable_root() -> PathBuf {
    if let Ok(env_root) = std::env::var("CADENCE_PORTABLE_ROOT") {
        let trimmed = env_root.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            if cfg!(target_os = "macos")
                && parent.file_name().and_then(|s| s.to_str()) == Some("MacOS")
            {
                if let Some(contents) = parent.parent() {
                    if contents.file_name().and_then(|s| s.to_str()) == Some("Contents") {
                        if let Some(app_bundle) = contents.parent() {
                            if let Some(root) = app_bundle.parent() {
                                return root.to_path_buf();
                            }
                        }
                    }
                }
            }
            if parent.file_name().and_then(|s| s.to_str()) == Some("runtime") {
                if let Some(root) = parent.parent() {
                    return root.to_path_buf();
                }
            }
            return parent.to_path_buf();
        }
    }

    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

fn read_manager_port(root: &Path) -> u16 {
    if let Ok(env_port) = std::env::var("CADENCE_MANAGER_PORT") {
        if let Ok(parsed) = env_port.trim().parse::<u16>() {
            if parsed >= 1024 {
                return parsed;
            }
        }
    }

    let cfg_path = root.join("data").join("manager-config.json");
    if let Ok(raw) = fs::read_to_string(cfg_path) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(port) = val.get("managerPort").and_then(|p| p.as_u64()) {
                if (1024..=65535).contains(&port) {
                    return port as u16;
                }
            }
        }
    }

    8787
}

fn find_runtime_binary(root: &Path) -> Option<PathBuf> {
    let exe_name = if cfg!(target_os = "windows") {
        "cadence-runtime.exe"
    } else {
        "cadence-runtime"
    };
    let candidates = [
        root.join("runtime").join(exe_name),
        root.join(exe_name),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn spawn_runtime(root: &Path, port: u16, minimized: bool) -> Option<Child> {
    let bin = find_runtime_binary(root)?;
    let mut cmd = Command::new(bin);
    cmd.current_dir(root)
        .env("CADENCE_PORTABLE_ROOT", root.as_os_str())
        .env("CADENCE_MANAGER_PORT", port.to_string())
        .env("CADENCE_NO_TRAY", "1")
        .env("CADENCE_DESKTOP_APP", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    if minimized {
        cmd.arg("--minimized");
    }

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd.spawn().ok()
}

fn send_local_http(port: u16, method: &str, path: &str) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(500)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(1200)));
    let body = if method == "POST" { "{}" } else { "" };
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 64];
    let Ok(n) = stream.read(&mut buf) else {
        return false;
    };
    if n == 0 {
        return false;
    }
    let head = String::from_utf8_lossy(&buf[..n]);
    head.contains(" 200 ") || head.contains(" 204 ")
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn shutdown_runtime_and_exit(app: &AppHandle, runtime_child: &Arc<Mutex<Option<Child>>>, port: u16) {
    let _ = send_local_http(port, "POST", "/api/manager/quit");
    let deadline = Instant::now() + Duration::from_millis(2500);
    loop {
        let exited = {
            let mut guard = runtime_child.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(child) = guard.as_mut() {
                match child.try_wait() {
                    Ok(Some(_)) => {
                        *guard = None;
                        true
                    }
                    Ok(None) => false,
                    Err(_) => {
                        *guard = None;
                        true
                    }
                }
            } else {
                true
            }
        };
        if exited || Instant::now() >= deadline {
            break;
        }
        std::thread::sleep(Duration::from_millis(80));
    }

    if let Some(mut child) = runtime_child
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
    {
        let _ = child.kill();
        let _ = child.wait();
    }

    app.exit(0);
}

fn main() {
    let minimized = std::env::args().any(|a| a.eq_ignore_ascii_case("--minimized"));
    let portable_root = resolve_portable_root();
    let manager_port = read_manager_port(&portable_root);
    let runtime_child: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let is_min = argv.iter().any(|a| a.eq_ignore_ascii_case("--minimized"));
            if !is_min {
                show_main_window(app);
            }
        }))
        .manage(RuntimeGuard(Arc::clone(&runtime_child)))
        .setup(move |app| {
            if !minimized {
                show_main_window(app.handle());
            }

            if !send_local_http(manager_port, "GET", "/api/manager/status") {
                if let Some(child) = spawn_runtime(&portable_root, manager_port, minimized) {
                    *runtime_child.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);
                }
            }

            let open_mgr = MenuItem::with_id(app, "open_mgr", "Open Cadence Manager", true, None::<&str>)?;
            let open_web = MenuItem::with_id(app, "open_web", "Open Cadence Web App", true, None::<&str>)?;
            let open_data = MenuItem::with_id(app, "open_data", "Open Data Folder", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let start_all = MenuItem::with_id(app, "start_all", "Start All", true, None::<&str>)?;
            let stop_all = MenuItem::with_id(app, "stop_all", "Stop All", true, None::<&str>)?;
            let restart_all = MenuItem::with_id(app, "restart_all", "Restart All", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let check_updates = MenuItem::with_id(app, "check_updates", "Check for Updates", true, None::<&str>)?;
            let sep3 = PredefinedMenuItem::separator(app)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Cadence", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &open_mgr,
                    &open_web,
                    &open_data,
                    &sep1,
                    &start_all,
                    &stop_all,
                    &restart_all,
                    &sep2,
                    &check_updates,
                    &sep3,
                    &quit,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::with_id("cadence-tray")
                .tooltip("Cadence Manager")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .on_menu_event(move |app_handle, event| match event.id.as_ref() {
                    "open_mgr" => show_main_window(app_handle),
                    "open_web" => {
                        std::thread::spawn(move || {
                            let _ = send_local_http(manager_port, "POST", "/api/manager/open-web");
                        });
                    }
                    "open_data" => {
                        std::thread::spawn(move || {
                            let _ = send_local_http(manager_port, "POST", "/api/manager/open-data");
                        });
                    }
                    "start_all" => {
                        std::thread::spawn(move || {
                            let _ = send_local_http(manager_port, "POST", "/api/manager/services/all/start");
                        });
                    }
                    "stop_all" => {
                        std::thread::spawn(move || {
                            let _ = send_local_http(manager_port, "POST", "/api/manager/services/all/stop");
                        });
                    }
                    "restart_all" => {
                        std::thread::spawn(move || {
                            let _ = send_local_http(manager_port, "POST", "/api/manager/services/all/restart");
                        });
                    }
                    "check_updates" => {
                        let handle = app_handle.clone();
                        std::thread::spawn(move || {
                            let _ = send_local_http(manager_port, "POST", "/api/manager/updates/check");
                            show_main_window(&handle);
                        });
                    }
                    "quit" => {
                        let handle = app_handle.clone();
                        let guard = Arc::clone(&app_handle.state::<RuntimeGuard>().0);
                        std::thread::spawn(move || {
                            shutdown_runtime_and_exit(&handle, &guard, manager_port);
                        });
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _tray = tray_builder.build(app)?;

            let handle = app.handle().clone();
            let guard = Arc::clone(&runtime_child);
            std::thread::spawn(move || {
                let deadline = Instant::now() + Duration::from_secs(15);
                while Instant::now() < deadline {
                    if send_local_http(manager_port, "GET", "/api/manager/status") {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(120));
                }

                if let Some(window) = handle.get_webview_window("main") {
                    if let Ok(url) = Url::parse(&format!("http://127.0.0.1:{manager_port}/")) {
                        let _ = window.navigate(url);
                    }
                }

                loop {
                    std::thread::sleep(Duration::from_millis(500));
                    let exited = {
                        let mut lock = guard.lock().unwrap_or_else(|e| e.into_inner());
                        if let Some(child) = lock.as_mut() {
                            match child.try_wait() {
                                Ok(Some(_)) => {
                                    *lock = None;
                                    true
                                }
                                _ => false,
                            }
                        } else {
                            false
                        }
                    };
                    if exited {
                        handle.exit(0);
                        break;
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Cadence Manager desktop app");

    let exit_child = Arc::clone(&app.state::<RuntimeGuard>().0);
    app.run(move |_app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(mut child) = exit_child.lock().unwrap_or_else(|e| e.into_inner()).take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    });
}
