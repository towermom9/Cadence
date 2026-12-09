using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace CadenceTray;

internal static class Program
{
    private const string MutexName = @"Local\CadencePortableManager";

    [STAThread]
    private static void Main(string[] args)
    {
        bool minimized = false;
        foreach (string arg in args)
        {
            if (string.Equals(arg, "--minimized", StringComparison.OrdinalIgnoreCase))
            {
                minimized = true;
            }
        }

        using var instanceMutex = new Mutex(true, MutexName, out bool createdNew);
        int initialManagerPort = ReadConfiguredPort("managerPort", 8787);

        if (!createdNew)
        {
            OpenUrl($"http://127.0.0.1:{initialManagerPort}");
            return;
        }

        ApplicationConfiguration.Initialize();
        using var context = new TrayApplicationContext(minimized, initialManagerPort);
        Application.Run(context);
    }

    internal static int ReadConfiguredPort(string propertyName, int fallback)
    {
        try
        {
            if (propertyName == "managerPort")
            {
                string? envPort = Environment.GetEnvironmentVariable("CADENCE_MANAGER_PORT");
                if (int.TryParse(envPort, out int parsedEnv) && parsedEnv >= 1024 && parsedEnv <= 65535)
                {
                    return parsedEnv;
                }
            }

            string configPath = Path.Combine(AppContext.BaseDirectory, "data", "manager-config.json");
            if (!File.Exists(configPath)) return fallback;

            using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(configPath));
            if (doc.RootElement.TryGetProperty(propertyName, out JsonElement prop) &&
                prop.TryGetInt32(out int val) &&
                val >= 1 && val <= 65535)
            {
                return val;
            }
        }
        catch
        {
            // Ignore malformed config and use fallback port.
        }
        return fallback;
    }

    internal static void OpenUrl(string url)
    {
        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = url,
                UseShellExecute = true
            });
        }
        catch
        {
            // Ignore shell open errors.
        }
    }
}

internal sealed class TrayApplicationContext : ApplicationContext
{
    private readonly string _appDir;
    private readonly HttpClient _http;
    private readonly NotifyIcon _notifyIcon;
    private readonly Icon _trayIcon;
    private readonly ContextMenuStrip _menu;
    private readonly ToolStripMenuItem _autostartItem;
    private readonly ToolStripMenuItem _statusItem;
    private readonly System.Windows.Forms.Timer _pollTimer;
    private readonly SynchronizationContext? _uiContext;

    private Process? _managerProcess;
    private int _managerPort;
    private int _cadencePort;
    private bool _exiting;

    public TrayApplicationContext(bool minimized, int initialManagerPort)
    {
        _appDir = AppContext.BaseDirectory;
        _uiContext = SynchronizationContext.Current;
        _managerPort = initialManagerPort;
        _cadencePort = Program.ReadConfiguredPort("cadencePort", 8000);
        _http = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };

        _trayIcon = LoadOrCreateTrayIcon();
        _menu = new ContextMenuStrip();

        _statusItem = new ToolStripMenuItem("Cadence Portable - Starting...") { Enabled = false };
        var openManagerItem = new ToolStripMenuItem("Open Manager Dashboard", null, (_, _) =>
            Program.OpenUrl($"http://127.0.0.1:{_managerPort}"));
        var openWebItem = new ToolStripMenuItem("Open Cadence Web App", null, (_, _) =>
            Program.OpenUrl($"http://127.0.0.1:{_cadencePort}"));

        var startAllItem = new ToolStripMenuItem("Start All Services", null, async (_, _) =>
            await PostActionAsync("/api/manager/services/all/start"));
        var stopAllItem = new ToolStripMenuItem("Stop All Services", null, async (_, _) =>
            await PostActionAsync("/api/manager/services/all/stop"));
        var restartAllItem = new ToolStripMenuItem("Restart All Services", null, async (_, _) =>
            await PostActionAsync("/api/manager/services/all/restart"));

        _autostartItem = new ToolStripMenuItem("Start with Windows");
        _autostartItem.Click += async (_, _) => await ToggleAutostartAsync();

        var openFolderItem = new ToolStripMenuItem("Open Portable Folder", null, (_, _) => OpenPortableFolder());
        var quitItem = new ToolStripMenuItem("Quit Cadence", null, async (_, _) => await QuitAsync());

        _menu.Items.Add(_statusItem);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(openManagerItem);
        _menu.Items.Add(openWebItem);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(startAllItem);
        _menu.Items.Add(stopAllItem);
        _menu.Items.Add(restartAllItem);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(_autostartItem);
        _menu.Items.Add(openFolderItem);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(quitItem);

        _menu.Opening += async (_, _) => await SyncMenuStateAsync();

        _notifyIcon = new NotifyIcon
        {
            Icon = _trayIcon,
            Text = "Cadence Portable",
            Visible = true,
            ContextMenuStrip = _menu
        };
        _notifyIcon.DoubleClick += (_, _) => Program.OpenUrl($"http://127.0.0.1:{_managerPort}");

        StartManagerDaemon(minimized);

        _pollTimer = new System.Windows.Forms.Timer { Interval = 5000 };
        _pollTimer.Tick += async (_, _) => await RefreshStatusAsync();
        _pollTimer.Start();
        _ = RefreshStatusAsync();
    }

    private Icon LoadOrCreateTrayIcon()
    {
        string icoPath = Path.Combine(_appDir, "cadence.ico");
        if (File.Exists(icoPath))
        {
            try
            {
                return new Icon(icoPath);
            }
            catch
            {
                // Fall back to generated icon.
            }
        }

        using var bmp = new Bitmap(32, 32);
        using (Graphics g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Color.Transparent);

            using var bgBrush = new SolidBrush(Color.FromArgb(14, 14, 18));
            using var borderPen = new Pen(Color.FromArgb(124, 92, 255), 2f);
            g.FillEllipse(bgBrush, 1, 1, 29, 29);
            g.DrawEllipse(borderPen, 1, 1, 29, 29);

            using var barBrush = new SolidBrush(Color.FromArgb(148, 122, 255));
            g.FillRectangle(barBrush, 8, 13, 3, 7);
            g.FillRectangle(barBrush, 14, 8, 4, 16);
            g.FillRectangle(barBrush, 21, 11, 3, 10);
        }

        IntPtr hIcon = bmp.GetHicon();
        return Icon.FromHandle(hIcon);
    }

    private void StartManagerDaemon(bool minimized)
    {
        string managerExe = Path.Combine(_appDir, "cadence-manager.exe");
        if (!File.Exists(managerExe))
        {
            _statusItem.Text = "Missing cadence-manager.exe";
            _notifyIcon.ShowBalloonTip(
                4000,
                "Cadence Portable",
                "cadence-manager.exe was not found in the application folder.",
                ToolTipIcon.Error
            );
            return;
        }

        var psi = new ProcessStartInfo
        {
            FileName = managerExe,
            Arguments = minimized ? "--minimized" : "",
            WorkingDirectory = _appDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden
        };
        psi.Environment["CADENCE_MANAGER_PORT"] = _managerPort.ToString();

        _managerProcess = Process.Start(psi);
        if (_managerProcess != null)
        {
            _managerProcess.EnableRaisingEvents = true;
            _managerProcess.Exited += (_, _) =>
            {
                if (_exiting) return;
                _uiContext?.Post(_ => {
                    if (!_exiting) _statusItem.Text = "Manager daemon stopped";
                }, null);
            };
        }
    }

    private async Task RefreshStatusAsync()
    {
        try
        {
            string json = await _http.GetStringAsync($"http://127.0.0.1:{_managerPort}/api/manager/status");
            using JsonDocument doc = JsonDocument.Parse(json);
            JsonElement root = doc.RootElement;

            if (root.TryGetProperty("config", out JsonElement cfg))
            {
                if (cfg.TryGetProperty("cadencePort", out JsonElement cp) && cp.TryGetInt32(out int cVal))
                    _cadencePort = cVal;
                if (cfg.TryGetProperty("managerPort", out JsonElement mp) && mp.TryGetInt32(out int mVal))
                    _managerPort = mVal;
            }

            string cadenceState = root.GetProperty("cadence").GetProperty("state").GetString() ?? "stopped";
            string lavalinkState = root.GetProperty("lavalink").GetProperty("state").GetString() ?? "stopped";
            bool autostart = root.TryGetProperty("autostartEnabled", out JsonElement autoProp) && autoProp.GetBoolean();

            _autostartItem.Checked = autostart;
            string label = $"Cadence: {cadenceState} | Lavalink: {lavalinkState}";
            _statusItem.Text = label;
            _notifyIcon.Text = label.Length > 63 ? label.Substring(0, 63) : label;
        }
        catch
        {
            _statusItem.Text = "Manager daemon offline";
            _notifyIcon.Text = "Cadence Portable - Offline";
        }
    }

    private async Task SyncMenuStateAsync()
    {
        await RefreshStatusAsync();
    }

    private async Task PostActionAsync(string path)
    {
        try
        {
            using var content = new StringContent("{}", Encoding.UTF8, "application/json");
            await _http.PostAsync($"http://127.0.0.1:{_managerPort}{path}", content);
            await RefreshStatusAsync();
        }
        catch (Exception ex)
        {
            _notifyIcon.ShowBalloonTip(3000, "Cadence Portable", $"Action failed: {ex.Message}", ToolTipIcon.Warning);
        }
    }

    private async Task ToggleAutostartAsync()
    {
        try
        {
            bool targetState = !_autostartItem.Checked;
            string payload = JsonSerializer.Serialize(new { enabled = targetState });
            using var content = new StringContent(payload, Encoding.UTF8, "application/json");
            var res = await _http.PostAsync($"http://127.0.0.1:{_managerPort}/api/manager/autostart", content);
            if (res.IsSuccessStatusCode)
            {
                _autostartItem.Checked = targetState;
            }
        }
        catch
        {
            // Ignore autostart toggle failure when offline.
        }
    }

    private void OpenPortableFolder()
    {
        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = "explorer.exe",
                Arguments = $"\"{_appDir.TrimEnd('\\')}\"",
                UseShellExecute = true
            });
        }
        catch
        {
            // Ignore shell error.
        }
    }

    private async Task QuitAsync()
    {
        if (_exiting) return;
        _exiting = true;
        _pollTimer.Stop();

        try
        {
            using var content = new StringContent("{}", Encoding.UTF8, "application/json");
            await _http.PostAsync($"http://127.0.0.1:{_managerPort}/api/manager/quit", content);
            await Task.Delay(350);
        }
        catch
        {
            // Proceed to kill child process if HTTP quit failed.
        }

        try
        {
            if (_managerProcess != null && !_managerProcess.HasExited)
            {
                _managerProcess.Kill(entireProcessTree: true);
            }
        }
        catch
        {
            // Already exited.
        }

        _notifyIcon.Visible = false;
        Application.Exit();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _pollTimer.Dispose();
            _menu.Dispose();
            _notifyIcon.Dispose();
            _trayIcon.Dispose();
            _http.Dispose();
        }
        base.Dispose(disposing);
    }
}
