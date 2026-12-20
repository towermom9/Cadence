import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import pkg from "../package.json";
import { redactSecrets } from "../server/logger";
import {
  checkGitHubLatestRelease,
  createInitialUpdateStatus,
  DEFAULT_UPDATE_REPO,
  UPDATE_CHECK_TTL_MS,
  type UpdateStatusDTO,
} from "../shared/update";
import { renderManagerHtml } from "./manager-ui";

export interface ManagerConfig {
  managerPort: number;
  cadencePort: number;
  lavalinkPort: number;
  autoStartServices: boolean;
  autoRestartOnCrash: boolean;
  openBrowserOnLaunch: boolean;
  startMinimized: boolean;
  audioPrecacheEnabled: boolean;
  checkUpdatesOnLaunch: boolean;
  dashboardUrl: string;
  javaHeapMb: number;
  extraJavaArgs: string;
}

export type ServiceTarget = "cadence" | "lavalink";
export type ServiceState = "stopped" | "starting" | "running" | "stopping" | "error";

export interface ServiceStatus {
  state: ServiceState;
  pid: number | null;
  uptimeMs: number;
  port: number;
  healthy: boolean;
  version?: string | null;
  exitCode: number | null;
  restartCount: number;
}

export interface JavaDetection {
  ok: boolean;
  majorVersion: number | null;
  source: "portable" | "java_home" | "path" | "none";
  executable: string | null;
  rawVersion: string | null;
}

export interface JavaInstallStatus {
  active: boolean;
  status: "idle" | "downloading" | "extracting" | "completed" | "failed";
  progressPct: number;
  downloadedMb: number;
  totalMb: number;
  message: string;
}

export interface ManagerLogEntry {
  id: number;
  ts: string;
  source: "cadence" | "lavalink" | "manager";
  level: "info" | "warn" | "error";
  message: string;
}

export interface ManagerStatusPayload {
  rootDir: string;
  port: number;
  platform: string;
  arch: string;
  isCompiled: boolean;
  autostartEnabled: boolean;
  config: ManagerConfig;
  cadence: ServiceStatus;
  lavalink: ServiceStatus;
  java: JavaDetection;
  javaInstall: JavaInstallStatus;
  update: UpdateStatusDTO;
}

export interface PortableManagerOptions {
  rootDir?: string;
  dataDir?: string;
  version?: string;
  autoExitOnQuit?: boolean;
  openUrl?: (url: string) => Promise<void>;
  openFolder?: (dir: string) => Promise<void>;
  updateRepo?: string;
  fetchImpl?: typeof fetch;
}

const DEFAULT_MANAGER_CONFIG: ManagerConfig = {
  managerPort: 8787,
  cadencePort: 8000,
  lavalinkPort: 2333,
  autoStartServices: true,
  autoRestartOnCrash: true,
  openBrowserOnLaunch: true,
  startMinimized: false,
  audioPrecacheEnabled: true,
  checkUpdatesOnLaunch: true,
  dashboardUrl: "",
  javaHeapMb: 512,
  extraJavaArgs: "",
};

const RUN_REG_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_REG_VALUE = "CadencePortable";
const MAC_LAUNCH_AGENT_LABEL = "com.cadence.portable";
const LINUX_DESKTOP_FILENAME = "cadence-portable.desktop";
const MAX_LOG_ENTRIES = 600;
const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function toBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  return fallback;
}

/**
 * Normalize and clamp manager configuration values with safe defaults.
 */
export function normalizeManagerConfig(raw: unknown): ManagerConfig {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    managerPort: clampInt(obj.managerPort, 1024, 65535, DEFAULT_MANAGER_CONFIG.managerPort),
    cadencePort: clampInt(obj.cadencePort, 1, 65535, DEFAULT_MANAGER_CONFIG.cadencePort),
    lavalinkPort: clampInt(obj.lavalinkPort, 1, 65535, DEFAULT_MANAGER_CONFIG.lavalinkPort),
    autoStartServices: toBool(obj.autoStartServices, DEFAULT_MANAGER_CONFIG.autoStartServices),
    autoRestartOnCrash: toBool(obj.autoRestartOnCrash, DEFAULT_MANAGER_CONFIG.autoRestartOnCrash),
    openBrowserOnLaunch: toBool(
      obj.openBrowserOnLaunch ?? obj.openDashboardOnStart,
      DEFAULT_MANAGER_CONFIG.openBrowserOnLaunch
    ),
    startMinimized: toBool(obj.startMinimized, DEFAULT_MANAGER_CONFIG.startMinimized),
    audioPrecacheEnabled: toBool(
      obj.audioPrecacheEnabled,
      DEFAULT_MANAGER_CONFIG.audioPrecacheEnabled
    ),
    checkUpdatesOnLaunch: toBool(
      obj.checkUpdatesOnLaunch,
      DEFAULT_MANAGER_CONFIG.checkUpdatesOnLaunch
    ),
    dashboardUrl: typeof obj.dashboardUrl === "string" ? obj.dashboardUrl.trim() : "",
    javaHeapMb: clampInt(obj.javaHeapMb, 128, 16384, DEFAULT_MANAGER_CONFIG.javaHeapMb),
    extraJavaArgs: typeof obj.extraJavaArgs === "string" ? obj.extraJavaArgs.trim() : "",
  };
}

/**
 * Build `Bun.spawn` options that always suppress Windows console windows (`windowsHide: true`).
 */
export function buildHiddenSpawnOptions<
  const T extends Record<string, unknown> = Record<string, never>,
>(
  options?: T
): { stdin: "ignore" } & Omit<T, "windowsHide"> & { windowsHide: true } {
  return {
    stdin: "ignore",
    ...(options ?? ({} as T)),
    windowsHide: true,
  } as { stdin: "ignore" } & Omit<T, "windowsHide"> & { windowsHide: true };
}

/**
 * Build the platform command to open a URL in the default browser without flashing a shell window on Windows.
 */
export function buildBrowserOpenCommand(
  url: string,
  platform: NodeJS.Platform = process.platform
): string[] {
  if (platform === "win32") {
    return ["rundll32.exe", "url.dll,FileProtocolHandler", url];
  }
  if (platform === "darwin") {
    return ["open", url];
  }
  return ["xdg-open", url];
}

/**
 * Format the Windows HKCU Run registry command string for Cadence portable.
 */
export function buildAutostartCommand(exePath: string, minimized = true): string {
  const clean = exePath.trim().replace(/^"+|"+$/g, "");
  return minimized ? `"${clean}" --minimized` : `"${clean}"`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Build macOS ~/Library/LaunchAgents/com.cadence.portable.plist XML content.
 */
export function buildMacLaunchAgentPlist(exePath: string, minimized = true): string {
  const clean = exePath.trim().replace(/^"+|"+$/g, "");
  const args = minimized
    ? `    <string>${escapeXml(clean)}</string>\n    <string>--minimized</string>`
    : `    <string>${escapeXml(clean)}</string>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key>",
    `  <string>${MAC_LAUNCH_AGENT_LABEL}</string>`,
    "  <key>ProgramArguments</key>",
    "  <array>",
    args,
    "  </array>",
    "  <key>RunAtLoad</key>",
    "  <true/>",
    "  <key>KeepAlive</key>",
    "  <false/>",
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
}

/**
 * Build Linux ~/.config/autostart/cadence-portable.desktop entry content.
 */
export function buildLinuxDesktopEntry(exePath: string, minimized = true): string {
  const clean = exePath.trim().replace(/^"+|"+$/g, "");
  const execLine = minimized ? `"${clean}" --minimized` : `"${clean}"`;
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Version=1.0",
    "Name=Cadence Portable",
    "Comment=Cadence Discord Music Bot and Web Dashboard",
    `Exec=${execLine}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

/**
 * Build Adoptium Temurin JRE 21 download URL for a given Node platform and CPU architecture.
 */
export function buildAdoptiumJreUrl(platform: string, arch: string): string {
  const p = platform.toLowerCase();
  const os =
    p === "win32" || p === "windows"
      ? "windows"
      : p === "darwin" || p === "mac" || p === "macos"
        ? "mac"
        : "linux";

  const a = arch.toLowerCase();
  const mappedArch = a === "arm64" || a === "aarch64" ? "aarch64" : "x64";

  return `https://api.adoptium.net/v3/binary/latest/21/ga/${os}/${mappedArch}/jre/hotspot/normal/eclipse`;
}

/**
 * Parse major Java version from `java -version` output (supports 1.8 and modern 17/21+ formats).
 */
export function parseJavaMajorVersion(versionOutput: string): number | null {
  if (!versionOutput) return null;
  const quoted = versionOutput.match(/version\s+"([^"]+)"/i);
  const raw = quoted ? quoted[1] : versionOutput;
  const match = raw.match(/(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  const first = Number(match[1]);
  if (!Number.isFinite(first) || first <= 0) return null;
  if (first === 1 && match[2]) {
    const legacy = Number(match[2]);
    return Number.isFinite(legacy) && legacy > 0 ? legacy : null;
  }
  return first;
}

function unquoteEnvValue(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  const inlineComment = trimmed.match(/^([^\s#]+)\s+#.*$/);
  return inlineComment ? inlineComment[1] : trimmed;
}

function formatEnvValue(value: string): string {
  if (value === "") return "";
  if (/[\s#"'\\`]|\r|\n/.test(value)) {
    const escaped = value
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n");
    return `"${escaped}"`;
  }
  return value;
}

/**
 * Parse a .env file into a key/value record, ignoring comments and blank lines.
 */
export function parseEnvFile(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const withoutExport = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = withoutExport.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = withoutExport.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    const rawVal = withoutExport.slice(eqIndex + 1);
    out[key] = unquoteEnvValue(rawVal);
  }
  return out;
}

/**
 * Update an existing .env file content in-place while preserving comments, blank lines, and key ordering.
 */
export function serializeEnvFile(existingContent: string, updates: Record<string, string>): string {
  const eol = existingContent.includes("\r\n") ? "\r\n" : "\n";
  const pending = new Map<string, string>();
  for (const [k, v] of Object.entries(updates)) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
      pending.set(k, String(v ?? ""));
    }
  }

  const lines = existingContent.length > 0 ? existingContent.split(/\r?\n/) : [];
  const nextLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      nextLines.push(line);
      continue;
    }
    const hasExport = trimmed.startsWith("export ");
    const body = hasExport ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = body.indexOf("=");
    if (eqIdx <= 0) {
      nextLines.push(line);
      continue;
    }
    const key = body.slice(0, eqIdx).trim();
    if (!pending.has(key)) {
      nextLines.push(line);
      continue;
    }
    const nextValue = formatEnvValue(pending.get(key) ?? "");
    pending.delete(key);
    nextLines.push(`${hasExport ? "export " : ""}${key}=${nextValue}`);
  }

  if (pending.size > 0) {
    if (nextLines.length > 0 && nextLines[nextLines.length - 1].trim() !== "") {
      nextLines.push("");
    }
    for (const [k, v] of pending.entries()) {
      nextLines.push(`${k}=${formatEnvValue(v)}`);
    }
  }

  const joined = nextLines.join(eol);
  return joined.endsWith(eol) || joined === "" ? joined : joined + eol;
}

/**
 * Returns true when running inside a compiled standalone binary rather than `bun run`.
 */
export function isCompiledExecutable(): boolean {
  const execName = basename(process.execPath).toLowerCase();
  return execName !== "bun.exe" && execName !== "bun";
}

function resolveDefaultRootDir(): string {
  const portableRoot = process.env.CADENCE_PORTABLE_ROOT?.trim();
  if (portableRoot) {
    return resolve(portableRoot);
  }
  if (isCompiledExecutable()) {
    const execDir = dirname(process.execPath);
    if (basename(execDir).toLowerCase() === "runtime") {
      return dirname(execDir);
    }
    return execDir;
  }
  return process.cwd();
}

function splitArgs(input: string): string[] {
  const args: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) args.push(current);
  return args;
}

function buildWindowsTrayPsScript(): string {
  // Runs inside built-in Windows PowerShell (-STA) with .NET Framework WinForms (works on x64 and ARM64).
  return `
$ErrorActionPreference = "SilentlyContinue"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$managerPort = [int]($env:CADENCE_MANAGER_PORT)
if ($managerPort -le 0) { $managerPort = 8787 }
$cadencePort = [int]($env:CADENCE_PORT)
if ($cadencePort -le 0) { $cadencePort = 8000 }
$rootDir = $env:CADENCE_ROOT_DIR
$managerPid = [int]($env:CADENCE_MANAGER_PID)
$baseUrl = "http://127.0.0.1:$managerPort"

function New-CadenceIcon {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $bgBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(14, 14, 18))
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 0, 51)), 2.2
  $barBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 255, 255))
  $g.FillEllipse($bgBrush, 1, 1, 29, 29)
  $g.DrawEllipse($pen, 1, 1, 29, 29)
  $g.FillRectangle($barBrush, 8, 13, 3, 7)
  $g.FillRectangle($barBrush, 14, 8, 4, 16)
  $g.FillRectangle($barBrush, 21, 11, 3, 10)
  $hIcon = $bmp.GetHicon()
  $icon = [System.Drawing.Icon]::FromHandle($hIcon)
  $g.Dispose()
  $bgBrush.Dispose()
  $pen.Dispose()
  $barBrush.Dispose()
  $bmp.Dispose()
  return $icon
}

function Invoke-Api($method, $path, $body = $null) {
  try {
    $params = @{
      Uri = "$baseUrl$path"
      Method = $method
      TimeoutSec = 3
      UseBasicParsing = $true
    }
    if ($null -ne $body) {
      $params.ContentType = "application/json"
      $params.Body = $body
    }
    $res = Invoke-WebRequest @params
    if ($res.Content) { return ($res.Content | ConvertFrom-Json) }
  } catch {}
  return $null
}

$trayIcon = New-CadenceIcon
$menu = New-Object System.Windows.Forms.ContextMenuStrip

$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem "Cadence Manager - Starting..."
$statusItem.Enabled = $false

$openMgrItem = New-Object System.Windows.Forms.ToolStripMenuItem "Open Manager Dashboard"
$openMgrItem.Add_Click({ Start-Process "$baseUrl" })

$openWebItem = New-Object System.Windows.Forms.ToolStripMenuItem "Open Cadence Web App"
$openWebItem.Add_Click({ Start-Process "http://127.0.0.1:$script:cadencePort" })

$startAllItem = New-Object System.Windows.Forms.ToolStripMenuItem "Start All"
$startAllItem.Add_Click({ $null = Invoke-Api "POST" "/api/manager/services/all/start" "{}" })

$stopAllItem = New-Object System.Windows.Forms.ToolStripMenuItem "Stop All"
$stopAllItem.Add_Click({ $null = Invoke-Api "POST" "/api/manager/services/all/stop" "{}" })

$restartAllItem = New-Object System.Windows.Forms.ToolStripMenuItem "Restart All"
$restartAllItem.Add_Click({ $null = Invoke-Api "POST" "/api/manager/services/all/restart" "{}" })

$autostartItem = New-Object System.Windows.Forms.ToolStripMenuItem "Start with Windows"
$autostartItem.Add_Click({
  $next = -not $autostartItem.Checked
  $json = '{"enabled":' + $(if ($next) { 'true' } else { 'false' }) + '}'
  $resp = Invoke-Api "POST" "/api/manager/autostart" $json
  if ($resp -and $resp.ok) { $autostartItem.Checked = [bool]$resp.enabled }
})

$openFolderItem = New-Object System.Windows.Forms.ToolStripMenuItem "Open Portable Folder"
$openFolderItem.Add_Click({
  if ($rootDir) { Start-Process "explorer.exe" -ArgumentList ('"' + $rootDir + '"') }
})

$quitItem = New-Object System.Windows.Forms.ToolStripMenuItem "Quit Cadence"
$quitItem.Add_Click({
  $null = Invoke-Api "POST" "/api/manager/quit" "{}"
  $notify.Visible = $false
  $timer.Stop()
  [System.Windows.Forms.Application]::Exit()
})

$null = $menu.Items.Add($statusItem)
$null = $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$null = $menu.Items.Add($openMgrItem)
$null = $menu.Items.Add($openWebItem)
$null = $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$null = $menu.Items.Add($startAllItem)
$null = $menu.Items.Add($stopAllItem)
$null = $menu.Items.Add($restartAllItem)
$null = $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$null = $menu.Items.Add($autostartItem)
$null = $menu.Items.Add($openFolderItem)
$null = $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$null = $menu.Items.Add($quitItem)

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $trayIcon
$notify.Text = "Cadence Manager"
$notify.ContextMenuStrip = $menu
$notify.Visible = $true
$notify.Add_DoubleClick({ Start-Process "$baseUrl" })

function Refresh-TrayState {
  if ($managerPid -gt 0) {
    $alive = Get-Process -Id $managerPid -ErrorAction SilentlyContinue
    if (-not $alive) {
      $notify.Visible = $false
      $timer.Stop()
      [System.Windows.Forms.Application]::Exit()
      return
    }
  }
  $st = Invoke-Api "GET" "/api/manager/status"
  if ($st) {
    if ($st.config -and $st.config.cadencePort) { $script:cadencePort = [int]$st.config.cadencePort }
    $autostartItem.Checked = [bool]$st.autostartEnabled
    $label = "Cadence: $($st.cadence.state) | Lavalink: $($st.lavalink.state)"
    $statusItem.Text = $label
    if ($label.Length -gt 63) { $notify.Text = $label.Substring(0, 63) } else { $notify.Text = $label }
  }
}

$menu.add_Opening({ Refresh-TrayState })
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 5000
$timer.Add_Tick({ Refresh-TrayState })
$timer.Start()
Refresh-TrayState

[System.Windows.Forms.Application]::Run()
$notify.Dispose()
$trayIcon.Dispose()
`;
}

interface ManagedRuntime {
  proc: ReturnType<typeof Bun.spawn> | null;
  status: ServiceStatus;
  startedAt: number | null;
  manualStop: boolean;
  restartTimer: ReturnType<typeof setTimeout> | null;
}

export class PortableManager {
  readonly rootDir: string;
  readonly dataDir: string;
  readonly logsDir: string;
  readonly version: string;
  readonly autoExitOnQuit: boolean;

  private readonly configPath: string;
  private readonly envPath: string;
  private readonly openUrlFn: (url: string) => Promise<void>;
  private readonly openFolderFn: (dir: string) => Promise<void>;
  private readonly updateRepo: string;
  private readonly fetchImpl?: typeof fetch;

  private config: ManagerConfig;
  private logs: ManagerLogEntry[] = [];
  private nextLogId = 1;
  private logListeners = new Set<(entry: ManagerLogEntry) => void>();
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private trayProc: ReturnType<typeof Bun.spawn> | null = null;
  private quitting = false;

  private static readonly AUTOSTART_CACHE_TTL_MS = 30_000;

  private javaCache: JavaDetection | null = null;
  private autostartCache: { value: boolean; checkedAt: number } | null = null;
  private updateStatus: UpdateStatusDTO;
  private updateTimer: ReturnType<typeof setInterval> | null = null;
  private updateStartupTimer: ReturnType<typeof setTimeout> | null = null;
  private updateCheckInFlight: Promise<UpdateStatusDTO> | null = null;
  private javaInstall: JavaInstallStatus = {
    active: false,
    status: "idle",
    progressPct: 0,
    downloadedMb: 0,
    totalMb: 0,
    message: "",
  };

  private runtimes: Record<ServiceTarget, ManagedRuntime>;

  constructor(options: PortableManagerOptions = {}) {
    this.rootDir = resolve(options.rootDir ?? resolveDefaultRootDir());
    this.dataDir = resolve(options.dataDir ?? join(this.rootDir, "data"));
    this.logsDir = join(this.rootDir, "logs");
    this.version = options.version ?? (typeof pkg.version === "string" ? pkg.version : "0.3.2");
    this.autoExitOnQuit = options.autoExitOnQuit ?? true;
    this.configPath = join(this.dataDir, "manager-config.json");
    this.envPath = join(this.rootDir, ".env");
    this.updateRepo = options.updateRepo ?? process.env.CADENCE_UPDATE_REPO ?? DEFAULT_UPDATE_REPO;
    this.fetchImpl = options.fetchImpl;
    this.updateStatus = createInitialUpdateStatus(this.version);

    this.openUrlFn =
      options.openUrl ??
      (async (url: string) => {
        await openUrlInDefaultBrowser(url);
      });

    this.openFolderFn =
      options.openFolder ??
      (async (dir: string) => {
        if (process.platform === "win32") {
          Bun.spawn(["explorer.exe", dir], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
        } else if (process.platform === "darwin") {
          Bun.spawn(["open", dir], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
        } else {
          Bun.spawn(["xdg-open", dir], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
        }
      });

    mkdirSync(this.dataDir, { recursive: true });
    mkdirSync(this.logsDir, { recursive: true });

    this.config = this.loadConfig();

    const envPort = Number(this.loadEnv().PORT);
    if (Number.isFinite(envPort) && envPort >= 1 && envPort <= 65535 && !existsSync(this.configPath)) {
      this.config.cadencePort = Math.round(envPort);
    }

    this.runtimes = {
      lavalink: {
        proc: null,
        status: {
          state: "stopped",
          pid: null,
          uptimeMs: 0,
          port: this.config.lavalinkPort,
          healthy: false,
          version: null,
          exitCode: null,
          restartCount: 0,
        },
        startedAt: null,
        manualStop: false,
        restartTimer: null,
      },
      cadence: {
        proc: null,
        status: {
          state: "stopped",
          pid: null,
          uptimeMs: 0,
          port: this.config.cadencePort,
          healthy: false,
          version: null,
          exitCode: null,
          restartCount: 0,
        },
        startedAt: null,
        manualStop: false,
        restartTimer: null,
      },
    };
  }

  getConfig(): ManagerConfig {
    return { ...this.config };
  }

  getLogs(): ManagerLogEntry[] {
    return this.logs.slice();
  }

  subscribeLogs(listener: (entry: ManagerLogEntry) => void): () => void {
    this.logListeners.add(listener);
    return () => {
      this.logListeners.delete(listener);
    };
  }

  log(source: ManagerLogEntry["source"], level: ManagerLogEntry["level"], rawMessage: string): void {
    const clean = redactSecrets(rawMessage).replace(/\r?\n$/, "");
    if (!clean.trim()) return;
    const entry: ManagerLogEntry = {
      id: this.nextLogId++,
      ts: new Date().toISOString(),
      source,
      level,
      message: clean,
    };
    this.logs.push(entry);
    if (this.logs.length > MAX_LOG_ENTRIES) {
      this.logs.splice(0, this.logs.length - MAX_LOG_ENTRIES);
    }
    for (const listener of this.logListeners) {
      try {
        listener(entry);
      } catch {
        // Ignore disconnected SSE listeners.
      }
    }
    this.appendLogFile(source, `[${entry.ts}] [${level.toUpperCase()}] ${clean}\n`);
  }

  private appendLogFile(source: ManagerLogEntry["source"], line: string): void {
    try {
      mkdirSync(this.logsDir, { recursive: true });
      const filePath = join(this.logsDir, `${source}.log`);
      if (existsSync(filePath) && statSync(filePath).size > MAX_LOG_FILE_BYTES) {
        const rotated = join(this.logsDir, `${source}.log.1`);
        if (existsSync(rotated)) rmSync(rotated, { force: true });
        renameSync(filePath, rotated);
      }
      appendFileSync(filePath, line, "utf8");
    } catch {
      // Never crash manager on disk log write failures.
    }
  }

  private loadConfig(): ManagerConfig {
    try {
      if (existsSync(this.configPath)) {
        const parsed = JSON.parse(readFileSync(this.configPath, "utf8"));
        return normalizeManagerConfig(parsed);
      }
    } catch {
      // Fall back to defaults on corrupt config JSON.
    }
    return { ...DEFAULT_MANAGER_CONFIG };
  }

  saveConfig(partial: Partial<ManagerConfig>): ManagerConfig {
    const next = normalizeManagerConfig({ ...this.config, ...partial });
    this.config = next;
    mkdirSync(this.dataDir, { recursive: true });
    writeFileSync(this.configPath, JSON.stringify(next, null, 2) + "\n", "utf8");
    this.runtimes.cadence.status.port = next.cadencePort;
    this.runtimes.lavalink.status.port = next.lavalinkPort;
    return this.getConfig();
  }

  loadEnv(): Record<string, string> {
    if (existsSync(this.envPath)) {
      return parseEnvFile(readFileSync(this.envPath, "utf8"));
    }
    const examplePath = join(this.rootDir, ".env.example");
    if (existsSync(examplePath)) {
      return parseEnvFile(readFileSync(examplePath, "utf8"));
    }
    return {};
  }

  saveEnv(updates: Record<string, string>): Record<string, string> {
    let existing = "";
    if (existsSync(this.envPath)) {
      existing = readFileSync(this.envPath, "utf8");
    } else {
      const examplePath = join(this.rootDir, ".env.example");
      if (existsSync(examplePath)) {
        existing = readFileSync(examplePath, "utf8");
      }
    }
    const nextText = serializeEnvFile(existing, updates);
    writeFileSync(this.envPath, nextText, "utf8");
    return parseEnvFile(nextText);
  }

  async detectJava(forceRefresh = false): Promise<JavaDetection> {
    if (this.javaCache && !forceRefresh) {
      return this.javaCache;
    }

    const binName = process.platform === "win32" ? "java.exe" : "java";
    const candidates: Array<{ source: JavaDetection["source"]; exe: string }> = [];

    const portableDirect = join(this.rootDir, "jre", "bin", binName);
    const portableMacHome = join(this.rootDir, "jre", "Contents", "Home", "bin", binName);
    if (existsSync(portableDirect)) {
      candidates.push({ source: "portable", exe: portableDirect });
    }
    if (existsSync(portableMacHome)) {
      candidates.push({ source: "portable", exe: portableMacHome });
    }

    if (process.env.JAVA_HOME) {
      const homeExe = join(process.env.JAVA_HOME, "bin", binName);
      if (existsSync(homeExe)) {
        candidates.push({ source: "java_home", exe: homeExe });
      }
    }
    candidates.push({ source: "path", exe: "java" });

    for (const candidate of candidates) {
      try {
        const proc = Bun.spawn(
          [candidate.exe, "-version"],
          buildHiddenSpawnOptions({
            stdout: "pipe",
            stderr: "pipe",
          })
        );
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ]);
        if (exitCode !== 0 && !stdout && !stderr) continue;
        const combined = `${stderr}\n${stdout}`.trim();
        const major = parseJavaMajorVersion(combined);
        const firstLine = combined.split(/\r?\n/)[0] ?? null;
        this.javaCache = {
          ok: major !== null && major >= 17,
          majorVersion: major,
          source: candidate.source,
          executable: candidate.exe,
          rawVersion: firstLine,
        };
        return this.javaCache;
      } catch {
        // Try next Java candidate.
      }
    }

    this.javaCache = {
      ok: false,
      majorVersion: null,
      source: "none",
      executable: null,
      rawVersion: null,
    };
    return this.javaCache;
  }

  async installPortableJava(): Promise<JavaInstallStatus> {
    if (this.javaInstall.active) {
      return { ...this.javaInstall };
    }

    this.javaInstall = {
      active: true,
      status: "downloading",
      progressPct: 0,
      downloadedMb: 0,
      totalMb: 0,
      message: `Downloading Adoptium Temurin JRE 21 (${process.platform}/${process.arch})...`,
    };
    this.log("manager", "info", this.javaInstall.message);

    void this.runJavaInstall();
    return { ...this.javaInstall };
  }

  private async runJavaInstall(): Promise<void> {
    const isWin = process.platform === "win32";
    const tempDir = join(this.dataDir, "tmp-jre");
    const archivePath = join(tempDir, isWin ? "temurin-jre-21.zip" : "temurin-jre-21.tar.gz");
    const extractDir = join(tempDir, "extracted");
    const targetJreDir = join(this.rootDir, "jre");
    const downloadUrl = buildAdoptiumJreUrl(process.platform, process.arch);

    try {
      rmSync(tempDir, { recursive: true, force: true });
      mkdirSync(extractDir, { recursive: true });

      const res = await fetch(downloadUrl, { redirect: "follow" });
      if (!res.ok || !res.body) {
        throw new Error(`Adoptium download failed with HTTP ${res.status}`);
      }

      const contentLength = Number(res.headers.get("content-length") ?? 0);
      const chunks: Uint8Array[] = [];
      let downloaded = 0;
      const reader = res.body.getReader();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          downloaded += value.byteLength;
          this.javaInstall.downloadedMb = Number((downloaded / (1024 * 1024)).toFixed(1));
          this.javaInstall.totalMb =
            contentLength > 0 ? Number((contentLength / (1024 * 1024)).toFixed(1)) : 0;
          this.javaInstall.progressPct =
            contentLength > 0 ? Math.min(90, Math.round((downloaded / contentLength) * 90)) : 50;
        }
      }

      const combined = new Uint8Array(downloaded);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      writeFileSync(archivePath, combined);

      this.javaInstall.status = "extracting";
      this.javaInstall.progressPct = 92;
      this.javaInstall.message = "Extracting portable JRE 21...";
      this.log("manager", "info", "Extracting portable JRE 21 archive...");

      if (isWin) {
        const ps = Bun.spawn(
          [
            "powershell.exe",
            "-NoProfile",
            "-WindowStyle",
            "Hidden",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
          ],
          buildHiddenSpawnOptions({ stdout: "pipe", stderr: "pipe" })
        );
        const psExit = await ps.exited;
        if (psExit !== 0) {
          const errText = await new Response(ps.stderr).text();
          throw new Error(`Expand-Archive failed (${psExit}): ${errText.trim()}`);
        }
      } else {
        const tar = Bun.spawn(
          ["tar", "-xzf", archivePath, "-C", extractDir],
          buildHiddenSpawnOptions({
            stdout: "pipe",
            stderr: "pipe",
          })
        );
        const tarExit = await tar.exited;
        if (tarExit !== 0) {
          const errText = await new Response(tar.stderr).text();
          throw new Error(`tar extraction failed (${tarExit}): ${errText.trim()}`);
        }
      }

      const binName = isWin ? "java.exe" : "java";
      const entries = readdirSync(extractDir);
      const nestedRoot = entries.find(
        (name) =>
          existsSync(join(extractDir, name, "bin", binName)) ||
          existsSync(join(extractDir, name, "Contents", "Home", "bin", binName))
      );
      const sourceJreDir = nestedRoot ? join(extractDir, nestedRoot) : extractDir;
      const hasDirectBin = existsSync(join(sourceJreDir, "bin", binName));
      const hasMacBundleBin = existsSync(join(sourceJreDir, "Contents", "Home", "bin", binName));
      if (!hasDirectBin && !hasMacBundleBin) {
        throw new Error(`Extracted archive did not contain bin/${binName}`);
      }

      rmSync(targetJreDir, { recursive: true, force: true });
      cpSync(sourceJreDir, targetJreDir, { recursive: true });
      rmSync(tempDir, { recursive: true, force: true });

      await this.detectJava(true);
      this.javaInstall = {
        active: false,
        status: "completed",
        progressPct: 100,
        downloadedMb: this.javaInstall.downloadedMb,
        totalMb: this.javaInstall.totalMb,
        message: "Portable Java 21 installed into jre/.",
      };
      this.log("manager", "info", "Portable Java 21 installed successfully.");
    } catch (err) {
      rmSync(tempDir, { recursive: true, force: true });
      const msg = err instanceof Error ? err.message : String(err);
      this.javaInstall = {
        active: false,
        status: "failed",
        progressPct: 0,
        downloadedMb: 0,
        totalMb: 0,
        message: msg,
      };
      this.log("manager", "error", `Portable Java install failed: ${msg}`);
    }
  }

  private getLaunchTargetPath(): string {
    if (process.platform === "win32") {
      const winExe = join(this.rootDir, "Cadence.exe");
      if (existsSync(winExe)) return winExe;
    } else if (process.platform === "darwin") {
      const macBundleExe = join(this.rootDir, "Cadence.app", "Contents", "MacOS", "Cadence");
      if (existsSync(macBundleExe)) return macBundleExe;
      const macBin = join(this.rootDir, "cadence");
      if (existsSync(macBin)) return macBin;
    } else {
      const linuxBin = join(this.rootDir, "cadence");
      if (existsSync(linuxBin)) return linuxBin;
    }
    return process.execPath;
  }

  private getMacPlistPath(): string {
    return join(homedir(), "Library", "LaunchAgents", `${MAC_LAUNCH_AGENT_LABEL}.plist`);
  }

  private getLinuxDesktopPath(): string {
    return join(homedir(), ".config", "autostart", LINUX_DESKTOP_FILENAME);
  }

  async isAutostartEnabled(forceRefresh = false): Promise<boolean> {
    if (
      !forceRefresh &&
      this.autostartCache &&
      Date.now() - this.autostartCache.checkedAt < PortableManager.AUTOSTART_CACHE_TTL_MS
    ) {
      return this.autostartCache.value;
    }

    let enabled: boolean;
    if (process.platform === "win32") {
      try {
        const proc = Bun.spawn(
          ["reg.exe", "query", RUN_REG_KEY, "/v", RUN_REG_VALUE],
          buildHiddenSpawnOptions({
            stdout: "ignore",
            stderr: "ignore",
          })
        );
        enabled = (await proc.exited) === 0;
      } catch {
        enabled = false;
      }
    } else if (process.platform === "darwin") {
      enabled = existsSync(this.getMacPlistPath());
    } else {
      enabled = existsSync(this.getLinuxDesktopPath());
    }

    this.autostartCache = { value: enabled, checkedAt: Date.now() };
    return enabled;
  }

  async setAutostart(enabled: boolean): Promise<boolean> {
    const launchTarget = this.getLaunchTargetPath();

    if (process.platform === "win32") {
      if (enabled) {
        const command = buildAutostartCommand(launchTarget, true);
        const proc = Bun.spawn(
          ["reg.exe", "add", RUN_REG_KEY, "/v", RUN_REG_VALUE, "/t", "REG_SZ", "/d", command, "/f"],
          buildHiddenSpawnOptions({ stdout: "pipe", stderr: "pipe" })
        );
        const code = await proc.exited;
        if (code !== 0) {
          const err = await new Response(proc.stderr).text();
          throw new Error(`Failed to enable autostart: ${err.trim()}`);
        }
        this.autostartCache = { value: true, checkedAt: Date.now() };
        this.log("manager", "info", "Enabled Start at login (Windows HKCU Run).");
        return true;
      }

      const proc = Bun.spawn(
        ["reg.exe", "delete", RUN_REG_KEY, "/v", RUN_REG_VALUE, "/f"],
        buildHiddenSpawnOptions({
          stdout: "ignore",
          stderr: "ignore",
        })
      );
      await proc.exited;
      this.autostartCache = { value: false, checkedAt: Date.now() };
      this.log("manager", "info", "Disabled Start at login (Windows HKCU Run).");
      return false;
    }

    if (process.platform === "darwin") {
      const plistPath = this.getMacPlistPath();
      if (enabled) {
        mkdirSync(dirname(plistPath), { recursive: true });
        writeFileSync(plistPath, buildMacLaunchAgentPlist(launchTarget, true), "utf8");
        this.autostartCache = { value: true, checkedAt: Date.now() };
        this.log("manager", "info", `Enabled Start at login (${plistPath}).`);
        return true;
      }
      rmSync(plistPath, { force: true });
      this.autostartCache = { value: false, checkedAt: Date.now() };
      this.log("manager", "info", "Disabled Start at login (macOS LaunchAgent).");
      return false;
    }

    const desktopPath = this.getLinuxDesktopPath();
    if (enabled) {
      mkdirSync(dirname(desktopPath), { recursive: true });
      writeFileSync(desktopPath, buildLinuxDesktopEntry(launchTarget, true), "utf8");
      chmodSync(desktopPath, 0o755);
      this.autostartCache = { value: true, checkedAt: Date.now() };
      this.log("manager", "info", `Enabled Start at login (${desktopPath}).`);
      return true;
    }
    rmSync(desktopPath, { force: true });
    this.autostartCache = { value: false, checkedAt: Date.now() };
    this.log("manager", "info", "Disabled Start at login (XDG autostart).");
    return false;
  }

  startWindowsTray(managerPort: number): void {
    if (process.platform !== "win32") return;
    if (process.env.CADENCE_NO_TRAY === "1") return;
    if (this.trayProc) return;

    try {
      const script = buildWindowsTrayPsScript();
      const encoded = Buffer.from(script, "utf16le").toString("base64");
      const trayEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (v !== undefined) trayEnv[k] = v;
      }
      trayEnv.CADENCE_MANAGER_PORT = String(managerPort);
      trayEnv.CADENCE_PORT = String(this.config.cadencePort);
      trayEnv.CADENCE_ROOT_DIR = this.rootDir;
      trayEnv.CADENCE_MANAGER_PID = String(process.pid);

      this.trayProc = Bun.spawn(
        ["powershell.exe", "-NoProfile", "-WindowStyle", "Hidden", "-STA", "-EncodedCommand", encoded],
        buildHiddenSpawnOptions({
          cwd: this.rootDir,
          env: trayEnv,
          stdout: "ignore",
          stderr: "ignore",
        })
      );
      void this.trayProc.exited.then(() => {
        this.trayProc = null;
      });
    } catch (err) {
      this.log(
        "manager",
        "warn",
        `Could not start Windows system tray icon: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private async pipeStream(
    stream: ReadableStream<Uint8Array> | null | undefined,
    source: ServiceTarget,
    levelHint: "info" | "error"
  ): Promise<void> {
    if (!stream) return;
    const decoder = new TextDecoder();
    const reader = stream.getReader();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIdx = buffer.indexOf("\n");
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx);
          buffer = buffer.slice(newlineIdx + 1);
          const lower = line.toLowerCase();
          const level =
            lower.includes(" error") || lower.includes("[error]") || levelHint === "error"
              ? "error"
              : lower.includes(" warn") || lower.includes("[warn]")
                ? "warn"
                : "info";
          this.log(source, level, line);
          newlineIdx = buffer.indexOf("\n");
        }
      }
      if (buffer.trim()) {
        this.log(source, levelHint, buffer);
      }
    } catch {
      // Process closed.
    }
  }

  private async checkServiceHealth(target: ServiceTarget): Promise<void> {
    const rt = this.runtimes[target];
    if (!rt.proc) {
      rt.status.healthy = false;
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      if (target === "lavalink") {
        const env = this.loadEnv();
        const password = env.LAVALINK_SERVER_PASSWORD || env.LAVALINK_PASSWORD || "youshallnotpass";
        const res = await fetch(`http://127.0.0.1:${rt.status.port}/version`, {
          headers: { Authorization: password },
          signal: controller.signal,
        });
        if (res.ok) {
          const text = (await res.text()).trim();
          rt.status.healthy = true;
          rt.status.version = text || rt.status.version;
          if (rt.status.state === "starting") rt.status.state = "running";
        } else if (res.status === 401) {
          rt.status.healthy = true;
          if (rt.status.state === "starting") rt.status.state = "running";
        } else {
          rt.status.healthy = false;
        }
      } else {
        const res = await fetch(`http://127.0.0.1:${rt.status.port}/api/health`, {
          signal: controller.signal,
        });
        rt.status.healthy = res.ok;
        if (res.ok && rt.status.state === "starting") {
          rt.status.state = "running";
        }
      }
    } catch {
      rt.status.healthy = false;
    } finally {
      clearTimeout(timer);
    }
  }

  startHealthPolling(): void {
    if (this.healthTimer) return;
    this.healthTimer = setInterval(() => {
      for (const target of ["lavalink", "cadence"] as const) {
        const rt = this.runtimes[target];
        if (rt.proc && rt.startedAt) {
          rt.status.uptimeMs = Date.now() - rt.startedAt;
          void this.checkServiceHealth(target);
        }
      }
    }, 3000);
  }

  stopHealthPolling(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
  }

  async startService(target: ServiceTarget): Promise<void> {
    const rt = this.runtimes[target];
    if (rt.restartTimer) {
      clearTimeout(rt.restartTimer);
      rt.restartTimer = null;
    }
    if (rt.proc) return;
    rt.manualStop = false;
    rt.status.exitCode = null;
    rt.status.healthy = false;

    const envVars = this.loadEnv();
    const baseEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) baseEnv[k] = v;
    }
    for (const [k, v] of Object.entries(envVars)) {
      baseEnv[k] = v;
    }

    if (target === "lavalink") {
      const lavalinkDir = join(this.rootDir, "lavalink");
      const jarPath = join(lavalinkDir, "Lavalink.jar");
      if (!existsSync(jarPath)) {
        rt.status.state = "error";
        const msg = `Missing ${jarPath}. Ensure Lavalink.jar is placed in the lavalink folder.`;
        this.log("lavalink", "error", msg);
        throw new Error(msg);
      }
      const java = await this.detectJava(true);
      if (!java.ok || !java.executable) {
        rt.status.state = "error";
        const msg = "Java 17+ was not found. Use 'Install Portable Java 21' in the Manager UI.";
        this.log("lavalink", "error", msg);
        throw new Error(msg);
      }

      const args = [
        `-Xmx${this.config.javaHeapMb}m`,
        ...splitArgs(this.config.extraJavaArgs),
        "-jar",
        jarPath,
      ];
      baseEnv.SERVER_PORT = String(this.config.lavalinkPort);
      baseEnv.LAVALINK_SERVER_PASSWORD =
        baseEnv.LAVALINK_SERVER_PASSWORD || baseEnv.LAVALINK_PASSWORD || "youshallnotpass";
      baseEnv.SPOTIFY_PREFER_PARTNER_API = baseEnv.SPOTIFY_PREFER_PARTNER_API || "false";
      rt.status.port = this.config.lavalinkPort;
      rt.status.state = "starting";

      this.log("manager", "info", `Starting Lavalink on port ${this.config.lavalinkPort}...`);
      const proc = Bun.spawn(
        [java.executable, ...args],
        buildHiddenSpawnOptions({
          cwd: lavalinkDir,
          env: baseEnv,
          stdout: "pipe",
          stderr: "pipe",
        })
      );
      this.attachRuntime("lavalink", proc);
      return;
    }

    // Cadence server: self-spawn when compiled into unified binary; otherwise `bun run server/index.ts`.
    const devEntry = join(this.rootDir, "server", "index.ts");
    let cmd: string[];
    if (isCompiledExecutable()) {
      cmd = [process.execPath, "--server"];
    } else if (existsSync(devEntry)) {
      cmd = [process.execPath, "run", devEntry];
    } else {
      rt.status.state = "error";
      const msg = `Missing server entrypoint at ${devEntry}.`;
      this.log("cadence", "error", msg);
      throw new Error(msg);
    }

    baseEnv.PORT = String(this.config.cadencePort);
    baseEnv.DATA_DIR = this.dataDir;
    baseEnv.LAVALINK_HOST = baseEnv.LAVALINK_HOST || "127.0.0.1";
    baseEnv.LAVALINK_PORT = String(this.config.lavalinkPort);
    baseEnv.AUDIO_PRECACHE_ENABLED = this.config.audioPrecacheEnabled ? "true" : "false";
    baseEnv.INTERNAL_CALLBACK_URL =
      baseEnv.INTERNAL_CALLBACK_URL || `http://127.0.0.1:${this.config.cadencePort}`;
    if (this.config.dashboardUrl) {
      baseEnv.DASHBOARD_URL = this.config.dashboardUrl;
    } else if (!baseEnv.DASHBOARD_URL) {
      baseEnv.DASHBOARD_URL = `http://localhost:${this.config.cadencePort}`;
    }

    rt.status.port = this.config.cadencePort;
    rt.status.state = "starting";

    this.log("manager", "info", `Starting Cadence server on port ${this.config.cadencePort}...`);
    const proc = Bun.spawn(
      cmd,
      buildHiddenSpawnOptions({
        cwd: this.rootDir,
        env: baseEnv,
        stdout: "pipe",
        stderr: "pipe",
      })
    );
    this.attachRuntime("cadence", proc);
  }

  private attachRuntime(target: ServiceTarget, proc: ReturnType<typeof Bun.spawn>): void {
    const rt = this.runtimes[target];
    rt.proc = proc;
    rt.startedAt = Date.now();
    rt.status.pid = proc.pid;
    rt.status.uptimeMs = 0;

    void this.pipeStream(proc.stdout as ReadableStream<Uint8Array> | null, target, "info");
    void this.pipeStream(proc.stderr as ReadableStream<Uint8Array> | null, target, "error");
    setTimeout(() => void this.checkServiceHealth(target), 1200);

    void proc.exited.then((code) => {
      if (rt.proc !== proc) return;
      rt.proc = null;
      rt.startedAt = null;
      rt.status.pid = null;
      rt.status.uptimeMs = 0;
      rt.status.healthy = false;
      rt.status.exitCode = code;

      if (rt.manualStop || this.quitting) {
        rt.status.state = "stopped";
        this.log("manager", "info", `${target} stopped (exit code ${code}).`);
        return;
      }

      rt.status.state = code === 0 ? "stopped" : "error";
      this.log("manager", "warn", `${target} exited unexpectedly with code ${code}.`);

      if (this.config.autoRestartOnCrash && !this.quitting) {
        rt.status.restartCount += 1;
        const delayMs = Math.min(30000, 2000 * Math.pow(2, Math.min(4, rt.status.restartCount - 1)));
        this.log("manager", "info", `Scheduling ${target} restart in ${Math.round(delayMs / 1000)}s...`);
        rt.restartTimer = setTimeout(() => {
          rt.restartTimer = null;
          if (!rt.manualStop && !this.quitting) {
            void this.startService(target).catch(() => {});
          }
        }, delayMs);
      }
    });
  }

  async stopService(target: ServiceTarget): Promise<void> {
    const rt = this.runtimes[target];
    rt.manualStop = true;
    if (rt.restartTimer) {
      clearTimeout(rt.restartTimer);
      rt.restartTimer = null;
    }
    const proc = rt.proc;
    if (!proc) {
      rt.status.state = "stopped";
      rt.status.healthy = false;
      return;
    }

    rt.status.state = "stopping";
    await terminateProcessTree(proc);

    rt.proc = null;
    rt.startedAt = null;
    rt.status.pid = null;
    rt.status.uptimeMs = 0;
    rt.status.healthy = false;
    rt.status.state = "stopped";
  }

  async startAll(): Promise<void> {
    try {
      await this.startService("lavalink");
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        await this.checkServiceHealth("lavalink");
        if (this.runtimes.lavalink.status.healthy || !this.runtimes.lavalink.proc) break;
        await new Promise((r) => setTimeout(r, 600));
      }
    } catch (err) {
      this.log(
        "manager",
        "warn",
        `Lavalink did not start: ${err instanceof Error ? err.message : String(err)}. Continuing with Cadence.`
      );
    }
    await this.startService("cadence");
  }

  async stopAll(): Promise<void> {
    await Promise.all([this.stopService("cadence"), this.stopService("lavalink")]);
  }

  async restartAll(): Promise<void> {
    await this.stopAll();
    await this.startAll();
  }

  createBackup(): string {
    const sqlitePath = join(this.dataDir, "cadence.sqlite");
    if (!existsSync(sqlitePath)) {
      throw new Error("cadence.sqlite does not exist yet.");
    }
    const backupsDir = join(this.dataDir, "backups");
    mkdirSync(backupsDir, { recursive: true });
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const dest = join(backupsDir, `cadence-${stamp}.sqlite`);
    cpSync(sqlitePath, dest);
    this.log("manager", "info", `Database backup created at ${dest}`);
    return dest;
  }

  async openFolder(target: "root" | "data" | "logs"): Promise<void> {
    const dir = target === "data" ? this.dataDir : target === "logs" ? this.logsDir : this.rootDir;
    mkdirSync(dir, { recursive: true });
    await this.openFolderFn(dir);
  }

  async openBrowser(url: string): Promise<void> {
    await this.openUrlFn(url);
  }

  getUpdateStatus(): UpdateStatusDTO {
    return { ...this.updateStatus };
  }

  async checkForUpdates(force = false): Promise<UpdateStatusDTO> {
    const checkedMs = this.updateStatus.checkedAt ? Date.parse(this.updateStatus.checkedAt) : NaN;
    if (
      !force &&
      Number.isFinite(checkedMs) &&
      Date.now() - checkedMs < UPDATE_CHECK_TTL_MS &&
      (this.updateStatus.status === "available" || this.updateStatus.status === "up_to_date")
    ) {
      return { ...this.updateStatus };
    }

    if (this.updateCheckInFlight) {
      return this.updateCheckInFlight;
    }

    this.updateStatus = {
      ...this.updateStatus,
      status: "checking",
      error: null,
    };

    const runCheck = checkGitHubLatestRelease({
      currentVersion: this.version,
      repo: this.updateRepo,
      fetchImpl: this.fetchImpl,
    }).then((result) => {
      this.updateStatus = result;
      if (result.updateAvailable && result.latestVersion) {
        this.log(
          "manager",
          "info",
          `Update available: v${result.latestVersion} (currently v${result.currentVersion}).`
        );
      } else if (result.status === "error" && force && result.error) {
        this.log("manager", "warn", `Update check failed: ${result.error}`);
      }
      return { ...this.updateStatus };
    }).finally(() => {
      if (this.updateCheckInFlight === runCheck) {
        this.updateCheckInFlight = null;
      }
    });

    this.updateCheckInFlight = runCheck;
    return runCheck;
  }

  startUpdateChecking(): void {
    if (process.env.CADENCE_DISABLE_UPDATE_CHECK === "1") return;
    this.stopUpdateChecking();

    this.updateStartupTimer = setTimeout(() => {
      this.updateStartupTimer = null;
      if (!this.quitting && this.config.checkUpdatesOnLaunch) {
        void this.checkForUpdates(false);
      }
    }, 4000);
    if (typeof this.updateStartupTimer.unref === "function") {
      this.updateStartupTimer.unref();
    }

    this.updateTimer = setInterval(() => {
      if (!this.quitting && this.config.checkUpdatesOnLaunch) {
        void this.checkForUpdates(true);
      }
    }, UPDATE_CHECK_TTL_MS);
    if (typeof this.updateTimer.unref === "function") {
      this.updateTimer.unref();
    }
  }

  stopUpdateChecking(): void {
    if (this.updateStartupTimer) {
      clearTimeout(this.updateStartupTimer);
      this.updateStartupTimer = null;
    }
    if (this.updateTimer) {
      clearInterval(this.updateTimer);
      this.updateTimer = null;
    }
  }

  async getStatus(portOverride?: number): Promise<ManagerStatusPayload> {
    const [java, autostartEnabled] = await Promise.all([
      this.detectJava(false),
      this.isAutostartEnabled(),
    ]);
    for (const target of ["lavalink", "cadence"] as const) {
      const rt = this.runtimes[target];
      if (rt.proc && rt.startedAt) {
        rt.status.uptimeMs = Date.now() - rt.startedAt;
      }
    }
    return {
      rootDir: this.rootDir,
      port: portOverride ?? this.config.managerPort,
      platform: process.platform,
      arch: process.arch,
      isCompiled: isCompiledExecutable(),
      autostartEnabled,
      config: this.getConfig(),
      cadence: { ...this.runtimes.cadence.status },
      lavalink: { ...this.runtimes.lavalink.status },
      java,
      javaInstall: { ...this.javaInstall },
      update: this.getUpdateStatus(),
    };
  }

  async shutdown(exitProcess = true): Promise<void> {
    if (this.quitting) return;
    this.quitting = true;
    this.stopHealthPolling();
    this.stopUpdateChecking();
    if (this.trayProc) {
      const tray = this.trayProc;
      this.trayProc = null;
      await terminateProcessTree(tray, 1500);
    }
    await this.stopAll();
    if (exitProcess && this.autoExitOnQuit) {
      setTimeout(() => process.exit(0), 150);
    }
  }
}

async function openUrlInDefaultBrowser(url: string): Promise<void> {
  Bun.spawn(
    buildBrowserOpenCommand(url),
    buildHiddenSpawnOptions({ stdout: "ignore", stderr: "ignore" })
  );
}

async function terminateProcessTree(
  proc: ReturnType<typeof Bun.spawn>,
  waitMs = 3500
): Promise<void> {
  const pid = proc.pid;
  try {
    if (process.platform === "win32" && pid) {
      const killer = Bun.spawn(
        ["taskkill", "/PID", String(pid), "/T", "/F"],
        buildHiddenSpawnOptions({
          stdout: "ignore",
          stderr: "ignore",
        })
      );
      await killer.exited;
    } else {
      proc.kill("SIGTERM");
    }
  } catch {
    try {
      proc.kill();
    } catch {
      // Already exited.
    }
  }

  const exited = await Promise.race([
    proc.exited.then(() => true),
    new Promise<boolean>((resolveTimeout) => setTimeout(() => resolveTimeout(false), waitMs)),
  ]);

  if (!exited) {
    try {
      proc.kill("SIGKILL");
      await Promise.race([proc.exited, new Promise((r) => setTimeout(r, 1000))]);
    } catch {
      // Ignore already exited.
    }
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

/**
 * Create the local HTTP/SSE Manager server (loopback only).
 */
export function createManagerServer(
  manager: PortableManager,
  options: { port?: number; hostname?: string } = {}
): ReturnType<typeof Bun.serve> {
  const port = options.port ?? manager.getConfig().managerPort;
  const hostname = options.hostname ?? "127.0.0.1";

  const server = Bun.serve({
    hostname,
    port,
    idleTimeout: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const path = url.pathname;
      const method = req.method.toUpperCase();

      if (method === "GET" && path === "/") {
        return new Response(renderManagerHtml({ version: manager.version }), {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }

      if (method === "GET" && (path === "/brand/icon-accent-mask.png" || path === "/brand/icon-inner-mask.png")) {
        const fileName = basename(path);
        const candidates = [
          join(manager.rootDir, "web", "dist", "brand", fileName),
          join(manager.rootDir, "web", "public", "brand", fileName),
          join(manager.rootDir, "docs", "assets", fileName),
        ];
        const found = candidates.find((p) => existsSync(p));
        if (found) {
          return new Response(readFileSync(found), {
            headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
          });
        }
        return new Response("Not Found", { status: 404 });
      }

      if (method === "GET" && path === "/api/manager/status") {
        const status = await manager.getStatus(server.port);
        return jsonResponse(status);
      }

      if (method === "GET" && path === "/api/manager/config") {
        return jsonResponse({
          config: manager.getConfig(),
          env: manager.loadEnv(),
        });
      }

      if (method === "POST" && path === "/api/manager/config") {
        try {
          const body = (await req.json()) as {
            config?: Partial<ManagerConfig>;
            env?: Record<string, string>;
          };
          const savedConfig = body.config ? manager.saveConfig(body.config) : manager.getConfig();
          const syncedEnvUpdates: Record<string, string> = { ...(body.env ?? {}) };
          syncedEnvUpdates.PORT = String(savedConfig.cadencePort);
          syncedEnvUpdates.LAVALINK_PORT = String(savedConfig.lavalinkPort);
          syncedEnvUpdates.AUDIO_PRECACHE_ENABLED = savedConfig.audioPrecacheEnabled
            ? "true"
            : "false";
          syncedEnvUpdates.INTERNAL_CALLBACK_URL =
            syncedEnvUpdates.INTERNAL_CALLBACK_URL || `http://127.0.0.1:${savedConfig.cadencePort}`;
          syncedEnvUpdates.DASHBOARD_URL =
            savedConfig.dashboardUrl || `http://localhost:${savedConfig.cadencePort}`;
          if (syncedEnvUpdates.LAVALINK_PASSWORD && !syncedEnvUpdates.LAVALINK_SERVER_PASSWORD) {
            syncedEnvUpdates.LAVALINK_SERVER_PASSWORD = syncedEnvUpdates.LAVALINK_PASSWORD;
          }
          const savedEnv = manager.saveEnv(syncedEnvUpdates);
          manager.log("manager", "info", "Saved Manager configuration and .env settings.");
          return jsonResponse({ ok: true, config: savedConfig, env: savedEnv });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : "Invalid request payload" },
            400
          );
        }
      }

      const svcMatch = path.match(/^\/api\/manager\/services\/(all|cadence|lavalink)\/(start|stop|restart)$/);
      if (method === "POST" && svcMatch) {
        const target = svcMatch[1] as "all" | ServiceTarget;
        const action = svcMatch[2] as "start" | "stop" | "restart";
        try {
          if (target === "all") {
            if (action === "start") await manager.startAll();
            else if (action === "stop") await manager.stopAll();
            else await manager.restartAll();
          } else {
            if (action === "start") await manager.startService(target);
            else if (action === "stop") await manager.stopService(target);
            else {
              await manager.stopService(target);
              await manager.startService(target);
            }
          }
          return jsonResponse({ ok: true });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : String(err) },
            500
          );
        }
      }

      if (method === "GET" && path === "/api/manager/logs") {
        return jsonResponse({ logs: manager.getLogs() });
      }

      if (method === "GET" && path === "/api/manager/logs/stream") {
        const encoder = new TextEncoder();
        let unsubscribe: (() => void) | null = null;
        let heartbeat: ReturnType<typeof setInterval> | null = null;

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const sendEntry = (entry: ManagerLogEntry) => {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(entry)}\n\n`));
            };
            for (const entry of manager.getLogs().slice(-150)) {
              sendEntry(entry);
            }
            unsubscribe = manager.subscribeLogs(sendEntry);
            heartbeat = setInterval(() => {
              try {
                controller.enqueue(encoder.encode(": keepalive\n\n"));
              } catch {
                // Stream closed.
              }
            }, 15000);
          },
          cancel() {
            if (unsubscribe) unsubscribe();
            if (heartbeat) clearInterval(heartbeat);
          },
        });

        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          },
        });
      }

      if (method === "GET" && path === "/api/manager/autostart") {
        return jsonResponse({ enabled: await manager.isAutostartEnabled(true) });
      }

      if (method === "POST" && path === "/api/manager/autostart") {
        try {
          const body = (await req.json()) as { enabled?: boolean };
          const enabled = await manager.setAutostart(Boolean(body.enabled));
          return jsonResponse({ ok: true, enabled });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : String(err) },
            500
          );
        }
      }

      if (method === "POST" && path === "/api/manager/install-java") {
        const status = await manager.installPortableJava();
        return jsonResponse({ ok: true, javaInstall: status });
      }

      if (method === "POST" && path === "/api/manager/backup") {
        try {
          const backupPath = manager.createBackup();
          return jsonResponse({ ok: true, backupPath });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : String(err) },
            404
          );
        }
      }

      if (method === "POST" && path === "/api/manager/open-folder") {
        try {
          const body = (await req.json()) as { target?: string };
          const target =
            body.target === "data" || body.target === "logs" ? body.target : "root";
          await manager.openFolder(target);
          return jsonResponse({ ok: true });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : String(err) },
            500
          );
        }
      }

      if (method === "POST" && path === "/api/manager/open-data") {
        try {
          await manager.openFolder("data");
          return jsonResponse({ ok: true });
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : String(err) },
            500
          );
        }
      }

      if (method === "POST" && path === "/api/manager/open-web") {
        const cfg = manager.getConfig();
        const url = cfg.dashboardUrl || `http://localhost:${cfg.cadencePort}`;
        await manager.openBrowser(url);
        return jsonResponse({ ok: true, url });
      }

      if (method === "GET" && path === "/api/manager/updates") {
        return jsonResponse({ update: manager.getUpdateStatus() });
      }

      if (method === "POST" && path === "/api/manager/updates/check") {
        const update = await manager.checkForUpdates(true);
        return jsonResponse({ ok: update.status !== "error", update });
      }

      if (method === "POST" && path === "/api/manager/open-update") {
        const body = (await req.json().catch(() => ({}))) as { mode?: string };
        const update = manager.getUpdateStatus();
        const targetUrl =
          body.mode === "release"
            ? update.releaseUrl
            : update.assetDownloadUrl || update.releaseUrl;
        if (!targetUrl || !targetUrl.startsWith("https://")) {
          return jsonResponse({ error: "No update release URL is available yet." }, 404);
        }
        await manager.openBrowser(targetUrl);
        return jsonResponse({ ok: true, url: targetUrl });
      }

      if (method === "POST" && path === "/api/manager/quit") {
        void manager.shutdown(true);
        return jsonResponse({ ok: true });
      }

      return jsonResponse({ error: "Not found" }, 404);
    },
  });

  return server;
}

async function isManagerAlreadyRunning(port: number): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 600);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/manager/status`, {
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Start the Portable Manager daemon (with single-instance detection, optional Windows tray, and browser launch).
 */
export async function startPortableManager(): Promise<void> {
  const args = process.argv.slice(2);
  const isMinimized = args.includes("--minimized");
  const manager = new PortableManager();
  const cfg = manager.getConfig();
  const envPort = Number(process.env.CADENCE_MANAGER_PORT);
  const listenPort =
    Number.isFinite(envPort) && envPort >= 1024 && envPort <= 65535
      ? Math.round(envPort)
      : cfg.managerPort;

  if (await isManagerAlreadyRunning(listenPort)) {
    if (!isMinimized) {
      await openUrlInDefaultBrowser(`http://127.0.0.1:${listenPort}`);
    }
    process.exit(0);
  }

  const server = createManagerServer(manager, { port: listenPort });
  manager.startHealthPolling();
  manager.startUpdateChecking();
  manager.startWindowsTray(server.port);
  manager.log("manager", "info", `Cadence Manager listening on http://127.0.0.1:${server.port}`);

  if (cfg.autoStartServices) {
    void manager.startAll();
  }

  const isDesktopApp = process.env.CADENCE_DESKTOP_APP === "1";

  if (!isDesktopApp && !isMinimized && !cfg.startMinimized && cfg.openBrowserOnLaunch) {
    setTimeout(() => {
      void manager.openBrowser(`http://127.0.0.1:${server.port}`);
    }, 350);
  }

  const handleSignal = () => {
    void manager.shutdown(true).then(() => server.stop());
  };
  process.on("SIGINT", handleSignal);
  process.on("SIGTERM", handleSignal);
}

if (import.meta.main) {
  await startPortableManager();
}
