import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import pkg from "../package.json";
import { redactSecrets } from "../server/logger";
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
  autostartEnabled: boolean;
  config: ManagerConfig;
  cadence: ServiceStatus;
  lavalink: ServiceStatus;
  java: JavaDetection;
  javaInstall: JavaInstallStatus;
}

export interface PortableManagerOptions {
  rootDir?: string;
  dataDir?: string;
  version?: string;
  autoExitOnQuit?: boolean;
  openUrl?: (url: string) => Promise<void>;
  openFolder?: (dir: string) => Promise<void>;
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
  dashboardUrl: "",
  javaHeapMb: 512,
  extraJavaArgs: "",
};

const RUN_REG_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_REG_VALUE = "CadencePortable";
const MAX_LOG_ENTRIES = 600;
const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024;
const ADOPTIUM_JRE_21_URL =
  "https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jre/hotspot/normal/eclipse";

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
    dashboardUrl: typeof obj.dashboardUrl === "string" ? obj.dashboardUrl.trim() : "",
    javaHeapMb: clampInt(obj.javaHeapMb, 128, 16384, DEFAULT_MANAGER_CONFIG.javaHeapMb),
    extraJavaArgs: typeof obj.extraJavaArgs === "string" ? obj.extraJavaArgs.trim() : "",
  };
}

/**
 * Format the Windows HKCU Run registry command string for Cadence portable.
 */
export function buildAutostartCommand(exePath: string, minimized = true): string {
  const clean = exePath.trim().replace(/^"+|"+$/g, "");
  return minimized ? `"${clean}" --minimized` : `"${clean}"`;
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
  // Strip unquoted inline comments (`FOO=bar # comment`)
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

function resolveDefaultRootDir(): string {
  const portableRoot = process.env.CADENCE_PORTABLE_ROOT?.trim();
  if (portableRoot) {
    return resolve(portableRoot);
  }
  const execName = basename(process.execPath).toLowerCase();
  if (execName !== "bun.exe" && execName !== "bun") {
    return dirname(process.execPath);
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

  private config: ManagerConfig;
  private logs: ManagerLogEntry[] = [];
  private nextLogId = 1;
  private logListeners = new Set<(entry: ManagerLogEntry) => void>();
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private quitting = false;

  private javaCache: JavaDetection | null = null;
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
    this.version = options.version ?? (typeof pkg.version === "string" ? pkg.version : "0.3.1");
    this.autoExitOnQuit = options.autoExitOnQuit ?? true;
    this.configPath = join(this.dataDir, "manager-config.json");
    this.envPath = join(this.rootDir, ".env");

    this.openUrlFn =
      options.openUrl ??
      (async (url: string) => {
        if (process.platform === "win32") {
          Bun.spawn(["cmd", "/c", "start", "", url], { stdout: "ignore", stderr: "ignore" });
        }
      });

    this.openFolderFn =
      options.openFolder ??
      (async (dir: string) => {
        if (process.platform === "win32") {
          Bun.spawn(["explorer.exe", dir], { stdout: "ignore", stderr: "ignore" });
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

    const candidates: Array<{ source: JavaDetection["source"]; exe: string }> = [];
    const portableExe = join(this.rootDir, "jre", "bin", "java.exe");
    if (existsSync(portableExe)) {
      candidates.push({ source: "portable", exe: portableExe });
    }
    if (process.env.JAVA_HOME) {
      const homeExe = join(process.env.JAVA_HOME, "bin", "java.exe");
      if (existsSync(homeExe)) {
        candidates.push({ source: "java_home", exe: homeExe });
      }
    }
    candidates.push({ source: "path", exe: "java" });

    for (const candidate of candidates) {
      try {
        const proc = Bun.spawn([candidate.exe, "-version"], {
          stdout: "pipe",
          stderr: "pipe",
        });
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
      message: "Downloading Adoptium Temurin JRE 21 for Windows x64...",
    };
    this.log("manager", "info", this.javaInstall.message);

    // Run async in background so HTTP caller receives immediate acceptance.
    void this.runJavaInstall();
    return { ...this.javaInstall };
  }

  private async runJavaInstall(): Promise<void> {
    const tempDir = join(this.dataDir, "tmp-jre");
    const zipPath = join(tempDir, "temurin-jre-21.zip");
    const extractDir = join(tempDir, "extracted");
    const targetJreDir = join(this.rootDir, "jre");

    try {
      rmSync(tempDir, { recursive: true, force: true });
      mkdirSync(extractDir, { recursive: true });

      const res = await fetch(ADOPTIUM_JRE_21_URL, { redirect: "follow" });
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
      writeFileSync(zipPath, combined);

      this.javaInstall.status = "extracting";
      this.javaInstall.progressPct = 92;
      this.javaInstall.message = "Extracting portable JRE 21...";
      this.log("manager", "info", "Extracting portable JRE 21 archive...");

      const ps = Bun.spawn(
        [
          "powershell.exe",
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-Command",
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
        ],
        { stdout: "pipe", stderr: "pipe" }
      );
      const psExit = await ps.exited;
      if (psExit !== 0) {
        const errText = await new Response(ps.stderr).text();
        throw new Error(`Expand-Archive failed (${psExit}): ${errText.trim()}`);
      }

      const entries = readdirSync(extractDir);
      const nestedRoot = entries.find((name) => existsSync(join(extractDir, name, "bin", "java.exe")));
      const sourceJreDir = nestedRoot ? join(extractDir, nestedRoot) : extractDir;
      if (!existsSync(join(sourceJreDir, "bin", "java.exe"))) {
        throw new Error("Extracted archive did not contain bin/java.exe");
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

  async isAutostartEnabled(): Promise<boolean> {
    if (process.platform !== "win32") return false;
    try {
      const proc = Bun.spawn(["reg.exe", "query", RUN_REG_KEY, "/v", RUN_REG_VALUE], {
        stdout: "ignore",
        stderr: "ignore",
      });
      return (await proc.exited) === 0;
    } catch {
      return false;
    }
  }

  async setAutostart(enabled: boolean): Promise<boolean> {
    if (process.platform !== "win32") return false;
    if (enabled) {
      const trayExe = join(this.rootDir, "Cadence.exe");
      const managerExe = join(this.rootDir, "cadence-manager.exe");
      const launchTarget = existsSync(trayExe)
        ? trayExe
        : existsSync(managerExe)
          ? managerExe
          : process.execPath;
      const command = buildAutostartCommand(launchTarget, true);
      const proc = Bun.spawn(
        ["reg.exe", "add", RUN_REG_KEY, "/v", RUN_REG_VALUE, "/t", "REG_SZ", "/d", command, "/f"],
        { stdout: "pipe", stderr: "pipe" }
      );
      const code = await proc.exited;
      if (code !== 0) {
        const err = await new Response(proc.stderr).text();
        throw new Error(`Failed to enable autostart: ${err.trim()}`);
      }
      this.log("manager", "info", "Enabled Start with Windows (HKCU Run).");
      return true;
    }

    const proc = Bun.spawn(["reg.exe", "delete", RUN_REG_KEY, "/v", RUN_REG_VALUE, "/f"], {
      stdout: "ignore",
      stderr: "ignore",
    });
    await proc.exited;
    this.log("manager", "info", "Disabled Start with Windows (HKCU Run).");
    return false;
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
      rt.status.port = this.config.lavalinkPort;
      rt.status.state = "starting";

      this.log("manager", "info", `Starting Lavalink on port ${this.config.lavalinkPort}...`);
      const proc = Bun.spawn([java.executable, ...args], {
        cwd: lavalinkDir,
        env: baseEnv,
        stdout: "pipe",
        stderr: "pipe",
      });
      this.attachRuntime("lavalink", proc);
      return;
    }

    // Cadence server
    const serverExe = join(this.rootDir, "cadence-server.exe");
    const devEntry = join(this.rootDir, "server", "index.ts");
    let cmd: string[];
    if (existsSync(serverExe)) {
      cmd = [serverExe];
    } else if (existsSync(devEntry)) {
      cmd = [process.execPath, "run", devEntry];
    } else {
      rt.status.state = "error";
      const msg = `Missing ${serverExe}.`;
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
    const proc = Bun.spawn(cmd, {
      cwd: this.rootDir,
      env: baseEnv,
      stdout: "pipe",
      stderr: "pipe",
    });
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
    const pid = proc.pid;
    try {
      if (process.platform === "win32" && pid) {
        const killer = Bun.spawn(["taskkill", "/PID", String(pid), "/T", "/F"], {
          stdout: "ignore",
          stderr: "ignore",
        });
        await killer.exited;
      } else {
        proc.kill();
      }
    } catch {
      try {
        proc.kill();
      } catch {
        // Already exited.
      }
    }

    await Promise.race([proc.exited, new Promise((r) => setTimeout(r, 4000))]);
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
      autostartEnabled,
      config: this.getConfig(),
      cadence: { ...this.runtimes.cadence.status },
      lavalink: { ...this.runtimes.lavalink.status },
      java,
      javaInstall: { ...this.javaInstall },
    };
  }

  async shutdown(exitProcess = true): Promise<void> {
    if (this.quitting) return;
    this.quitting = true;
    this.stopHealthPolling();
    await this.stopAll();
    if (exitProcess && this.autoExitOnQuit) {
      setTimeout(() => process.exit(0), 150);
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
        return jsonResponse({ enabled: await manager.isAutostartEnabled() });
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

      if (method === "POST" && path === "/api/manager/quit") {
        void manager.shutdown(true);
        return jsonResponse({ ok: true });
      }

      return jsonResponse({ error: "Not found" }, 404);
    },
  });

  return server;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const isMinimized = args.includes("--minimized");
  const manager = new PortableManager();
  const cfg = manager.getConfig();
  const envPort = Number(process.env.CADENCE_MANAGER_PORT);
  const listenPort =
    Number.isFinite(envPort) && envPort >= 1024 && envPort <= 65535 ? Math.round(envPort) : cfg.managerPort;

  const server = createManagerServer(manager, { port: listenPort });
  manager.startHealthPolling();
  manager.log("manager", "info", `Cadence Portable Manager listening on http://127.0.0.1:${server.port}`);

  if (cfg.autoStartServices) {
    void manager.startAll();
  }

  if (!isMinimized && !cfg.startMinimized && cfg.openBrowserOnLaunch) {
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
