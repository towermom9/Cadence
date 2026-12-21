import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  buildPngIco,
  formatPortableArchiveName,
  PORTABLE_ARCHIVE_ROOT_FOLDER,
  PORTABLE_TARGETS,
  transformLavalinkYamlForPortable,
} from "../scripts/build-portable";
import {
  buildAdoptiumJreUrl,
  buildAutostartCommand,
  buildBrowserOpenCommand,
  buildHiddenSpawnOptions,
  buildLinuxDesktopEntry,
  buildMacLaunchAgentPlist,
  createManagerServer,
  normalizeManagerConfig,
  parseEnvFile,
  parseJavaMajorVersion,
  PortableManager,
  serializeEnvFile,
} from "../windows/manager";

describe("Cross-Platform Portable Manager helpers", () => {
  test("buildAutostartCommand quotes paths and appends --minimized when requested", () => {
    expect(buildAutostartCommand("C:\\Program Files\\Cadence\\Cadence.exe", true)).toBe(
      '"C:\\Program Files\\Cadence\\Cadence.exe" --minimized'
    );
    expect(buildAutostartCommand('"D:\\Cadence\\Cadence.exe"', false)).toBe(
      '"D:\\Cadence\\Cadence.exe"'
    );
  });

  test("buildMacLaunchAgentPlist generates valid LaunchAgent XML", () => {
    const plist = buildMacLaunchAgentPlist("/Applications/Cadence/cadence", true);
    expect(plist).toContain("<string>com.cadence.portable</string>");
    expect(plist).toContain("<string>/Applications/Cadence/cadence</string>");
    expect(plist).toContain("<string>--minimized</string>");
    expect(plist).toContain("<key>RunAtLoad</key>");
    expect(plist).toContain("<true/>");

    const noMin = buildMacLaunchAgentPlist("/Applications/Cadence/cadence", false);
    expect(noMin).not.toContain("--minimized");
  });

  test("buildLinuxDesktopEntry generates valid XDG desktop entry", () => {
    const desktop = buildLinuxDesktopEntry("/home/user/cadence/cadence", true);
    expect(desktop).toContain("[Desktop Entry]");
    expect(desktop).toContain("Type=Application");
    expect(desktop).toContain('Exec="/home/user/cadence/cadence" --minimized');
    expect(desktop).toContain("X-GNOME-Autostart-enabled=true");

    const noMin = buildLinuxDesktopEntry("/home/user/cadence/cadence", false);
    expect(noMin).toContain('Exec="/home/user/cadence/cadence"');
    expect(noMin).not.toContain("--minimized");
  });

  test("buildHiddenSpawnOptions enforces windowsHide and stdin ignore while preserving options", () => {
    const defaults = buildHiddenSpawnOptions();
    expect(defaults).toEqual({ stdin: "ignore", windowsHide: true });

    const custom = buildHiddenSpawnOptions({
      cwd: "C:\\Cadence",
      stdout: "pipe",
      stderr: "pipe",
      windowsHide: false,
    });
    expect(custom.cwd).toBe("C:\\Cadence");
    expect(custom.stdout).toBe("pipe");
    expect(custom.stderr).toBe("pipe");
    expect(custom.stdin).toBe("ignore");
    expect(custom.windowsHide).toBe(true);
  });

  test("buildBrowserOpenCommand avoids cmd.exe on Windows and maps Unix openers", () => {
    const url = "http://127.0.0.1:8000/?a=1&b=2";
    expect(buildBrowserOpenCommand(url, "win32")).toEqual([
      "rundll32.exe",
      "url.dll,FileProtocolHandler",
      url,
    ]);
    expect(buildBrowserOpenCommand(url, "darwin")).toEqual(["open", url]);
    expect(buildBrowserOpenCommand(url, "linux")).toEqual(["xdg-open", url]);
  });

  test("windows/manager.ts hides all subprocess consoles and avoids cmd /c start", () => {
    const repoRoot = resolve(import.meta.dir, "..");
    const source = readFileSync(join(repoRoot, "windows", "manager.ts"), "utf8");
    expect(source).not.toContain('["cmd", "/c"');

    const matches = [...source.matchAll(/Bun\.spawn\(/g)];
    expect(matches.length).toBeGreaterThan(0);

    for (const match of matches) {
      const idx = match.index ?? 0;
      const snippet = source.slice(idx, idx + 700);
      const isFolderOpen =
        snippet.includes('["explorer.exe", dir]') ||
        snippet.includes('["open", dir]') ||
        snippet.includes('["xdg-open", dir]');
      if (!isFolderOpen) {
        expect(snippet).toContain("buildHiddenSpawnOptions(");
      }
    }
  });

  test("buildAdoptiumJreUrl maps OS and architecture to Adoptium API endpoints", () => {
    expect(buildAdoptiumJreUrl("win32", "x64")).toBe(
      "https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jre/hotspot/normal/eclipse"
    );
    expect(buildAdoptiumJreUrl("win32", "arm64")).toBe(
      "https://api.adoptium.net/v3/binary/latest/21/ga/windows/aarch64/jre/hotspot/normal/eclipse"
    );
    expect(buildAdoptiumJreUrl("darwin", "arm64")).toBe(
      "https://api.adoptium.net/v3/binary/latest/21/ga/mac/aarch64/jre/hotspot/normal/eclipse"
    );
    expect(buildAdoptiumJreUrl("linux", "x64")).toBe(
      "https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jre/hotspot/normal/eclipse"
    );
  });

  test("formatPortableArchiveName and PORTABLE_TARGETS cover all 6 64-bit targets", () => {
    expect(Object.keys(PORTABLE_TARGETS).sort()).toEqual([
      "linux_arm64",
      "linux_x86-64",
      "mac_arm64",
      "mac_x86-64",
      "windows_arm64",
      "windows_x86-64",
    ]);
    expect(formatPortableArchiveName("windows", "x86-64", "0.3.2")).toBe(
      "Cadence_windows_x86-64-v0.3.2.zip"
    );
    expect(formatPortableArchiveName("mac", "arm64", "0.3.2")).toBe(
      "Cadence_mac_arm64-v0.3.2.zip"
    );
    expect(formatPortableArchiveName("linux", "x86-64", "0.3.2")).toBe(
      "Cadence_linux_x86-64-v0.3.2.zip"
    );
    expect(PORTABLE_ARCHIVE_ROOT_FOLDER).toBe("Cadence");

    const buildSrc = readFileSync(
      join(resolve(import.meta.dir, ".."), "scripts", "build-portable.ts"),
      "utf8"
    );
    expect(buildSrc).toContain("join(stageParent, PORTABLE_ARCHIVE_ROOT_FOLDER)");
    expect(buildSrc).not.toContain("join(opts.outDir, folderName)");
  });

  test("buildPngIco produces valid 22-byte ICO header plus PNG payload", () => {
    // Minimal synthetic PNG header with 64x64 dimensions in IHDR
    const fakePng = new Uint8Array(32);
    fakePng.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const dvPng = new DataView(fakePng.buffer);
    dvPng.setUint32(16, 64, false);
    dvPng.setUint32(20, 64, false);

    const ico = buildPngIco(fakePng);
    expect(ico.byteLength).toBe(22 + 32);
    const dvIco = new DataView(ico.buffer);
    expect(dvIco.getUint16(0, true)).toBe(0);
    expect(dvIco.getUint16(2, true)).toBe(1);
    expect(dvIco.getUint16(4, true)).toBe(1);
    expect(ico[6]).toBe(64);
    expect(ico[7]).toBe(64);
    expect(dvIco.getUint16(10, true)).toBe(1);
    expect(dvIco.getUint16(12, true)).toBe(32);
    expect(dvIco.getUint32(14, true)).toBe(32);
    expect(dvIco.getUint32(18, true)).toBe(22);
    expect(ico[22]).toBe(0x89);
  });

  test("parseJavaMajorVersion parses legacy 1.8 and modern 17/21 outputs", () => {
    expect(parseJavaMajorVersion('openjdk version "21.0.5" 2024-10-15')).toBe(21);
    expect(parseJavaMajorVersion('java version "17.0.12" 2024-07-16 LTS')).toBe(17);
    expect(parseJavaMajorVersion('java version "1.8.0_402"')).toBe(8);
    expect(parseJavaMajorVersion("not java output")).toBeNull();
  });

  test("normalizeManagerConfig clamps ports/heap and applies defaults", () => {
    const normalized = normalizeManagerConfig({
      managerPort: 80,
      cadencePort: 99999,
      lavalinkPort: "2333",
      javaHeapMb: 32,
      autoStartServices: "false",
      checkUpdatesOnLaunch: "false",
      extraJavaArgs: "  -XX:+UseG1GC  ",
    });
    expect(normalized.managerPort).toBe(1024);
    expect(normalized.cadencePort).toBe(65535);
    expect(normalized.lavalinkPort).toBe(2333);
    expect(normalized.javaHeapMb).toBe(128);
    expect(normalized.autoStartServices).toBe(false);
    expect(normalized.autoRestartOnCrash).toBe(true);
    expect(normalized.openBrowserOnLaunch).toBe(true);
    expect(normalized.audioPrecacheEnabled).toBe(true);
    expect(normalized.checkUpdatesOnLaunch).toBe(false);
    expect(normalized.dashboardUrl).toBe("");
    expect(normalized.extraJavaArgs).toBe("-XX:+UseG1GC");

    const defaults = normalizeManagerConfig({});
    expect(defaults.cadencePort).toBe(8000);
    expect(defaults.checkUpdatesOnLaunch).toBe(true);
  });

  test("PortableManager respects CADENCE_PORTABLE_ROOT when rootDir is omitted", () => {
    const prevRoot = process.env.CADENCE_PORTABLE_ROOT;
    const customRoot = mkdtempSync(join(tmpdir(), "cadence-portable-root-"));
    try {
      process.env.CADENCE_PORTABLE_ROOT = customRoot;
      const mgr = new PortableManager({ autoExitOnQuit: false });
      expect(mgr.rootDir).toBe(customRoot);
      expect(mgr.dataDir).toBe(join(customRoot, "data"));
    } finally {
      if (prevRoot === undefined) {
        delete process.env.CADENCE_PORTABLE_ROOT;
      } else {
        process.env.CADENCE_PORTABLE_ROOT = prevRoot;
      }
      rmSync(customRoot, { recursive: true, force: true });
    }
  });

  test("parseEnvFile and serializeEnvFile preserve comments and update keys", () => {
    const initial = [
      "# Discord config",
      "DISCORD_TOKEN=old-token",
      "PORT=8000",
      "# Leave comments untouched",
      'CUSTOM_GREETING="hello world"',
      "",
    ].join("\n");

    const parsed = parseEnvFile(initial);
    expect(parsed.DISCORD_TOKEN).toBe("old-token");
    expect(parsed.PORT).toBe("8000");
    expect(parsed.CUSTOM_GREETING).toBe("hello world");

    const updated = serializeEnvFile(initial, {
      DISCORD_TOKEN: "new-secret-token",
      OWNER_USER_ID: "1234567890",
      SPECIAL_VAL: "value with spaces",
    });

    expect(updated).toContain("# Discord config");
    expect(updated).toContain("# Leave comments untouched");
    expect(updated).toContain("DISCORD_TOKEN=new-secret-token");
    expect(updated).toContain('CUSTOM_GREETING="hello world"');
    expect(updated).toContain("OWNER_USER_ID=1234567890");
    expect(updated).toContain('SPECIAL_VAL="value with spaces"');
  });
});

describe("PortableManager persistence and HTTP endpoints", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "cadence-win-mgr-"));
  const dataDir = join(tempRoot, "data");
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(tempRoot, ".env"), "# Initial\nDISCORD_TOKEN=token-one\nPORT=8000\n", "utf8");

  const openedUrls: string[] = [];
  const assetName = `Cadence_${process.platform === "win32" ? "windows" : process.platform === "darwin" ? "mac" : "linux"}_${process.arch === "arm64" ? "arm64" : "x86-64"}-v9.9.9.zip`;
  const mockUpdateFetch = (async () =>
    new Response(
      JSON.stringify({
        tag_name: "v9.9.9",
        html_url: "https://github.com/towermom9/Cadence/releases/tag/v9.9.9",
        published_at: "2026-12-10T00:00:00Z",
        body: "## What's Changed\n\n- Added stable Cadence folder.\n",
        assets: [
          {
            name: assetName,
            browser_download_url: `https://github.com/towermom9/Cadence/releases/download/v9.9.9/${assetName}`,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )) as unknown as typeof fetch;

  const manager = new PortableManager({
    rootDir: tempRoot,
    dataDir,
    version: "0.3.2-test",
    autoExitOnQuit: false,
    openUrl: async (url) => {
      openedUrls.push(url);
    },
    fetchImpl: mockUpdateFetch,
  });
  const server = createManagerServer(manager, { port: 0, hostname: "127.0.0.1" });
  const baseUrl = `http://127.0.0.1:${server.port}`;

  afterAll(async () => {
    server.stop(true);
    await manager.shutdown(false);
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("GET / serves self-contained manager HTML without CDN links", async () => {
    const res = await fetch(`${baseUrl}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Cadence");
    expect(html).toContain("platform-badge");
    expect(html).toContain("in-spotify-id");
    expect(html).toContain("in-spotify-secret");
    expect(html).toContain("in-spotify-token-endpoint");
    expect(html).toContain("sw-spotify-partner");
    expect(html).toContain("sw-deezer-enabled");
    expect(html).toContain("in-deezer-key");
    expect(html).toContain("in-deezer-arl");
    expect(html).toContain("sw-apple-enabled");
    expect(html).toContain("in-apple-token");
    expect(html).toContain("in-additional-bot-tokens");
    expect(html).toContain("sw-discord-activity");
    expect(html).toContain("sw-flowery-tts");
    expect(html).not.toContain("\u2014");
    expect(html).not.toContain("cdn.");
  });

  test("GET /api/manager/status returns structured runtime status with platform/arch", async () => {
    const res = await fetch(`${baseUrl}/api/manager/status`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.rootDir).toBe(tempRoot);
    expect(json.port).toBe(server.port);
    expect(json.platform).toBe(process.platform);
    expect(json.arch).toBe(process.arch);
    expect(json.cadence).toBeDefined();
    expect(json.lavalink).toBeDefined();
    expect(json.java).toBeDefined();
    expect(json.update).toBeDefined();
  });

  test("GET /api/manager/updates, POST /updates/check, and POST /open-update handle releases", async () => {
    const initialRes = await fetch(`${baseUrl}/api/manager/updates`);
    expect(initialRes.status).toBe(200);
    const initialJson = (await initialRes.json()) as { update: { status: string } };
    expect(initialJson.update.status).toBe("idle");

    const beforeCheckOpenRes = await fetch(`${baseUrl}/api/manager/open-update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "download" }),
    });
    expect(beforeCheckOpenRes.status).toBe(404);

    const checkRes = await fetch(`${baseUrl}/api/manager/updates/check`, { method: "POST" });
    expect(checkRes.status).toBe(200);
    const checkJson = (await checkRes.json()) as {
      ok: boolean;
      update: {
        status: string;
        updateAvailable: boolean;
        latestVersion: string;
        assetDownloadUrl: string;
        releaseUrl: string;
      };
    };
    expect(checkJson.ok).toBe(true);
    expect(checkJson.update.status).toBe("available");
    expect(checkJson.update.updateAvailable).toBe(true);
    expect(checkJson.update.latestVersion).toBe("9.9.9");

    const openDlRes = await fetch(`${baseUrl}/api/manager/open-update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "download" }),
    });
    expect(openDlRes.status).toBe(200);
    expect(openedUrls.at(-1)).toBe(checkJson.update.assetDownloadUrl);

    const openRelRes = await fetch(`${baseUrl}/api/manager/open-update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "release" }),
    });
    expect(openRelRes.status).toBe(200);
    expect(openedUrls.at(-1)).toBe(checkJson.update.releaseUrl);
  });

  test("GET/POST /api/manager/config persists manager-config.json and .env", async () => {
    const postRes = await fetch(`${baseUrl}/api/manager/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        config: {
          cadencePort: 8123,
          lavalinkPort: 2444,
          javaHeapMb: 768,
          openBrowserOnLaunch: false,
          audioPrecacheEnabled: false,
          dashboardUrl: "https://cadence.example.com",
        },
        env: {
          SPOTIFY_CLIENT_ID: "sp-id",
          SPOTIFY_CLIENT_SECRET: "sp-secret",
          SPOTIFY_PREFER_PARTNER_API: "false",
          DEEZER_ENABLED: "true",
          APPLE_MUSIC_ENABLED: "true",
          LAVALINK_PASSWORD: "secret-pass",
        },
      }),
    });
    expect(postRes.status).toBe(200);
    const postJson = (await postRes.json()) as {
      ok: boolean;
      config: {
        cadencePort: number;
        lavalinkPort: number;
        javaHeapMb: number;
        openBrowserOnLaunch: boolean;
        audioPrecacheEnabled: boolean;
        dashboardUrl: string;
      };
      env: Record<string, string>;
    };
    expect(postJson.ok).toBe(true);
    expect(postJson.config.cadencePort).toBe(8123);
    expect(postJson.config.lavalinkPort).toBe(2444);
    expect(postJson.config.javaHeapMb).toBe(768);
    expect(postJson.config.openBrowserOnLaunch).toBe(false);
    expect(postJson.config.audioPrecacheEnabled).toBe(false);
    expect(postJson.config.dashboardUrl).toBe("https://cadence.example.com");
    expect(postJson.env.PORT).toBe("8123");
    expect(postJson.env.LAVALINK_PORT).toBe("2444");
    expect(postJson.env.DASHBOARD_URL).toBe("https://cadence.example.com");
    expect(postJson.env.AUDIO_PRECACHE_ENABLED).toBe("false");
    expect(postJson.env.INTERNAL_CALLBACK_URL).toBe("http://127.0.0.1:8123");
    expect(postJson.env.LAVALINK_SERVER_PASSWORD).toBe("secret-pass");
    expect(postJson.env.DISCORD_TOKEN).toBe("token-one");

    const diskCfg = JSON.parse(readFileSync(join(dataDir, "manager-config.json"), "utf8"));
    expect(diskCfg.javaHeapMb).toBe(768);
    expect(diskCfg.audioPrecacheEnabled).toBe(false);
    expect(diskCfg.openBrowserOnLaunch).toBe(false);
    expect(diskCfg.dashboardUrl).toBe("https://cadence.example.com");
    expect(existsSync(join(tempRoot, ".env"))).toBe(true);

    const getRes = await fetch(`${baseUrl}/api/manager/config`);
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { env: Record<string, string> };
    expect(getJson.env.SPOTIFY_CLIENT_ID).toBe("sp-id");
    expect(getJson.env.SPOTIFY_CLIENT_SECRET).toBe("sp-secret");
    expect(getJson.env.SPOTIFY_PREFER_PARTNER_API).toBe("false");
    expect(getJson.env.DEEZER_ENABLED).toBe("true");
    expect(getJson.env.APPLE_MUSIC_ENABLED).toBe("true");
    expect(getJson.env.PORT).toBe("8123");
  });

  test("transformLavalinkYamlForPortable disables partner API default, clears sidecar URLs, and pins plugin versions", () => {
    const repoRoot = resolve(import.meta.dir, "..");
    const templateYml = readFileSync(join(repoRoot, "lavalink", "application.yml"), "utf8");
    const transformed = transformLavalinkYamlForPortable(templateYml, {
      ytVersion: "yt-snap-123",
      lavasrcVersion: "d169a9f",
      lavalyricsVersion: "1.1.0",
      sponsorblockVersion: "3.0.1",
      lavadspxVersion: "0.0.5",
    });

    expect(transformed).toContain("address: 127.0.0.1");
    expect(transformed).toContain('url: "${YT_CIPHER_URL:}"');
    expect(transformed).toContain('customTokenEndpoint: "${SPOTIFY_TOKEN_ENDPOINT:}"');
    expect(transformed).toContain("preferPartnerApi: ${SPOTIFY_PREFER_PARTNER_API:false}");
    expect(transformed).toContain("youtube-plugin:${YT_PLUGIN_VERSION:yt-snap-123}");
    expect(transformed).toContain("lavasrc-plugin:${LAVASRC_PLUGIN_VERSION:d169a9f}");
    expect(transformed).toContain("lavalyrics-plugin:${LAVALYRICS_PLUGIN_VERSION:1.1.0}");
    expect(transformed).toContain("sponsorblock-plugin:${SPONSORBLOCK_PLUGIN_VERSION:3.0.1}");
    expect(transformed).toContain("lavadspx-plugin:${LAVADSPX_PLUGIN_VERSION:0.0.5}");
    expect(transformed).toContain("repository: https://jitpack.io");
  });

  test("POST /api/manager/open-data route exists and is wired in windows/manager.ts", () => {
    const repoRoot = resolve(import.meta.dir, "..");
    const mgrSrc = readFileSync(join(repoRoot, "windows", "manager.ts"), "utf8");
    expect(mgrSrc).toContain('path === "/api/manager/open-data"');
    expect(mgrSrc).toContain('manager.openFolder("data")');
  });

  test("GET /api/manager/logs returns redacted log entries", async () => {
    manager.log("manager", "info", "Connected user@example.com with token test");
    const res = await fetch(`${baseUrl}/api/manager/logs`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { logs: Array<{ message: string }> };
    expect(Array.isArray(json.logs)).toBe(true);
    expect(json.logs.some((l) => l.message.includes("[REDACTED_EMAIL]"))).toBe(true);
  });

  test("Tauri v2 desktop project config, Cargo.toml, and RGBA icons are valid and synced", () => {
    const repoRoot = resolve(import.meta.dir, "..");
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      version: string;
    };
    const tauriConf = JSON.parse(
      readFileSync(join(repoRoot, "desktop", "src-tauri", "tauri.conf.json"), "utf8")
    ) as { productName: string; version: string; app?: { windows?: Array<{ title?: string }> } };
    expect(tauriConf.productName).toBe("Cadence");
    expect(tauriConf.version).toBe(pkg.version);
    expect(tauriConf.app?.windows?.[0]?.title).toBe("Cadence Manager");

    const cargoToml = readFileSync(join(repoRoot, "desktop", "src-tauri", "Cargo.toml"), "utf8");
    expect(cargoToml).toContain('name = "Cadence"');
    expect(cargoToml).toContain(`version = "${pkg.version}"`);
    expect(cargoToml).toContain("tray-icon");
    expect(cargoToml).toContain("tauri-plugin-single-instance");

    const pngBytes = readFileSync(join(repoRoot, "desktop", "src-tauri", "icons", "icon.png"));
    expect(pngBytes[0]).toBe(0x89);
    expect(pngBytes[1]).toBe(0x50);
    expect(pngBytes[25]).toBe(6); // 32-bit RGBA color type

    const icoBytes = readFileSync(join(repoRoot, "desktop", "src-tauri", "icons", "icon.ico"));
    expect(icoBytes[2]).toBe(1);
    expect(icoBytes[4]).toBe(1);

    const managerUiSrc = readFileSync(join(repoRoot, "windows", "manager-ui.ts"), "utf8");
    expect(managerUiSrc).toContain(`opts?.version || "${pkg.version}"`);

    const desktopWfPath = join(repoRoot, ".github", "workflows", "desktop-build.yml");
    expect(existsSync(desktopWfPath)).toBe(true);
    expect(existsSync(join(repoRoot, ".github", "workflows", "docker-publish.yml"))).toBe(true);
    expect(existsSync(join(repoRoot, ".github", "workflows", "release.yml"))).toBe(false);

    const desktopWf = readFileSync(desktopWfPath, "utf8");
    expect(desktopWf).toContain("workflow_run:");
    expect(desktopWf).toContain('"Publish Docker Image"');
    expect(desktopWf).toContain("gh release view");
    expect(desktopWf).toContain("should_build");
    expect(desktopWf).toContain("target_sha");
    expect(desktopWf).toContain("publish-release:");
    expect(desktopWf).toContain("contents: write");
    expect(desktopWf).toContain("cancel-in-progress: false");
  });
});
