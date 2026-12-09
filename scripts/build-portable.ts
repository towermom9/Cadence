import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import pkg from "../package.json";

export interface PortableTargetSpec {
  id: string;
  platform: "windows" | "mac" | "linux";
  arch: "x86-64" | "arm64";
  bunTarget: string;
  binaryName: "Cadence.exe" | "cadence";
  launcherName?: "Cadence.command" | "start-cadence.sh";
}

export const PORTABLE_TARGETS: Record<string, PortableTargetSpec> = {
  "windows_x86-64": {
    id: "windows_x86-64",
    platform: "windows",
    arch: "x86-64",
    bunTarget: "bun-windows-x64",
    binaryName: "Cadence.exe",
  },
  windows_arm64: {
    id: "windows_arm64",
    platform: "windows",
    arch: "arm64",
    bunTarget: "bun-windows-arm64",
    binaryName: "Cadence.exe",
  },
  "mac_x86-64": {
    id: "mac_x86-64",
    platform: "mac",
    arch: "x86-64",
    bunTarget: "bun-darwin-x64",
    binaryName: "cadence",
    launcherName: "Cadence.command",
  },
  mac_arm64: {
    id: "mac_arm64",
    platform: "mac",
    arch: "arm64",
    bunTarget: "bun-darwin-arm64",
    binaryName: "cadence",
    launcherName: "Cadence.command",
  },
  "linux_x86-64": {
    id: "linux_x86-64",
    platform: "linux",
    arch: "x86-64",
    bunTarget: "bun-linux-x64",
    binaryName: "cadence",
    launcherName: "start-cadence.sh",
  },
  linux_arm64: {
    id: "linux_arm64",
    platform: "linux",
    arch: "arm64",
    bunTarget: "bun-linux-arm64",
    binaryName: "cadence",
    launcherName: "start-cadence.sh",
  },
};

export function formatPortableArchiveName(
  platform: PortableTargetSpec["platform"],
  arch: PortableTargetSpec["arch"],
  version: string
): string {
  return `Cadence_${platform}_${arch}-v${version}.zip`;
}

/**
 * Wrap raw PNG image bytes in a valid 22-byte Windows ICO header + directory entry.
 */
export function buildPngIco(pngBytes: Uint8Array, width?: number, height?: number): Uint8Array {
  let w = width ?? 256;
  let h = height ?? 256;

  // Read exact PNG IHDR dimensions when available (offset 16..24 big-endian).
  if (
    width === undefined &&
    height === undefined &&
    pngBytes.byteLength >= 24 &&
    pngBytes[0] === 0x89 &&
    pngBytes[1] === 0x50 &&
    pngBytes[2] === 0x4e &&
    pngBytes[3] === 0x47
  ) {
    const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
    w = view.getUint32(16, false);
    h = view.getUint32(20, false);
  }

  const out = new Uint8Array(22 + pngBytes.byteLength);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0, true); // Reserved
  dv.setUint16(2, 1, true); // Image type: 1 = ICO
  dv.setUint16(4, 1, true); // Image count: 1
  out[6] = w >= 256 ? 0 : w;
  out[7] = h >= 256 ? 0 : h;
  out[8] = 0; // Color palette count
  out[9] = 0; // Reserved
  dv.setUint16(10, 1, true); // Color planes
  dv.setUint16(12, 32, true); // Bits per pixel
  dv.setUint32(14, pngBytes.byteLength, true); // Image size
  dv.setUint32(18, 22, true); // Offset to image data
  out.set(pngBytes, 22);
  return out;
}

interface BuildCliOptions {
  targets: PortableTargetSpec[];
  skipWebBuild: boolean;
  skipLavalinkDownload: boolean;
  outDir: string;
}

function defaultHostTargetId(): string {
  const arch = process.arch === "arm64" ? "arm64" : "x86-64";
  if (process.platform === "darwin") return `mac_${arch}`;
  if (process.platform === "linux") return `linux_${arch}`;
  return `windows_${arch}`;
}

function parseCliArgs(argv: string[]): BuildCliOptions {
  let targetArg = defaultHostTargetId();
  let skipWebBuild = false;
  let skipLavalinkDownload = false;
  let outDir = "dist";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--skip-web-build") {
      skipWebBuild = true;
    } else if (arg === "--skip-lavalink-download") {
      skipLavalinkDownload = true;
    } else if (arg === "--skip-tray") {
      // Legacy flag kept as no-op for backward script compatibility.
    } else if (arg === "--target" && argv[i + 1]) {
      targetArg = argv[++i];
    } else if (arg.startsWith("--target=")) {
      targetArg = arg.slice(9);
    } else if (arg === "--out" && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg.startsWith("--out=")) {
      outDir = arg.slice(6);
    }
  }

  let targets: PortableTargetSpec[];
  if (targetArg === "all") {
    targets = Object.values(PORTABLE_TARGETS);
  } else {
    const names = targetArg.split(",").map((s) => s.trim()).filter(Boolean);
    targets = names.map((name) => {
      const spec = PORTABLE_TARGETS[name];
      if (!spec) {
        const valid = Object.keys(PORTABLE_TARGETS).join(", ");
        throw new Error(`Unknown portable target "${name}". Valid targets: ${valid}, all`);
      }
      return spec;
    });
  }

  return {
    targets,
    skipWebBuild,
    skipLavalinkDownload,
    outDir: resolve(process.cwd(), outDir),
  };
}

function runCommand(cmd: string[], cwd: string): void {
  console.log(`> ${cmd.join(" ")}`);
  const res = Bun.spawnSync(cmd, {
    cwd,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (res.exitCode !== 0) {
    throw new Error(`Command failed (${res.exitCode}): ${cmd.join(" ")}`);
  }
}

async function fetchLatestMavenVersion(metadataUrl: string): Promise<string> {
  const res = await fetch(metadataUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch Maven metadata (${res.status}): ${metadataUrl}`);
  }
  const xml = await res.text();
  const snapshotVal = xml.match(
    /<snapshotVersion>[\s\S]*?<extension>jar<\/extension>[\s\S]*?<value>([^<]+)<\/value>/
  );
  if (snapshotVal?.[1]) return snapshotVal[1].trim();
  const releaseMatch = xml.match(/<release>([^<]+)<\/release>/);
  if (releaseMatch?.[1]) return releaseMatch[1].trim();
  const latestMatch = xml.match(/<latest>([^<]+)<\/latest>/);
  if (latestMatch?.[1]) return latestMatch[1].trim();
  const versionMatches = [...xml.matchAll(/<version>([^<]+)<\/version>/g)];
  if (versionMatches.length > 0) {
    return versionMatches[versionMatches.length - 1][1].trim();
  }
  throw new Error(`Could not determine version from ${metadataUrl}`);
}

async function downloadFile(url: string, destPath: string): Promise<void> {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status}): ${url}`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  writeFileSync(destPath, buf);
}

interface CachedLavalinkArtifacts {
  jarPath: string | null;
  pluginFiles: string[];
  ytVersion: string;
  lavasrcVersion: string;
  lavalyricsVersion: string;
}

async function prepareLavalinkCache(
  repoRoot: string,
  cacheDir: string,
  skipDownload: boolean
): Promise<CachedLavalinkArtifacts> {
  mkdirSync(cacheDir, { recursive: true });
  const result: CachedLavalinkArtifacts = {
    jarPath: null,
    pluginFiles: [],
    ytVersion: "e41dd95f8bd134b51e75080fb28cc805fecb431a",
    lavasrcVersion: "4.8.3",
    lavalyricsVersion: "1.1.0",
  };

  const repoJar = join(repoRoot, "lavalink", "Lavalink.jar");
  const cachedJar = join(cacheDir, "Lavalink.jar");

  if (existsSync(repoJar)) {
    result.jarPath = repoJar;
  } else if (existsSync(cachedJar)) {
    result.jarPath = cachedJar;
  } else if (!skipDownload) {
    console.log("Downloading latest Lavalink v4 JAR...");
    let jarUrl = "https://github.com/lavalink-devs/Lavalink/releases/latest/download/Lavalink.jar";
    try {
      const releaseRes = await fetch("https://api.github.com/repos/lavalink-devs/Lavalink/releases/latest", {
        headers: { "User-Agent": "Cadence-Portable-Builder" },
      });
      if (releaseRes.ok) {
        const releaseJson = (await releaseRes.json()) as {
          assets?: Array<{ name?: string; browser_download_url?: string }>;
        };
        const jarAsset = releaseJson.assets?.find((a) => a.name === "Lavalink.jar");
        if (jarAsset?.browser_download_url) {
          jarUrl = jarAsset.browser_download_url;
        }
      }
    } catch {
      // Use direct latest download URL fallback.
    }
    await downloadFile(jarUrl, cachedJar);
    result.jarPath = cachedJar;
  } else {
    console.log("[warn] Skipping Lavalink download; Lavalink.jar was not staged.");
  }

  if (!skipDownload) {
    const pluginSpecs = [
      {
        name: "youtube-plugin",
        metaUrl: "https://maven.lavalink.dev/snapshots/dev/lavalink/youtube/youtube-plugin/maven-metadata.xml",
        baseUrl: "https://maven.lavalink.dev/snapshots/dev/lavalink/youtube/youtube-plugin",
        assign: (ver: string) => {
          result.ytVersion = ver;
        },
      },
      {
        name: "lavasrc-plugin",
        metaUrl: "https://maven.lavalink.dev/releases/com/github/topi314/lavasrc/lavasrc-plugin/maven-metadata.xml",
        baseUrl: "https://maven.lavalink.dev/releases/com/github/topi314/lavasrc/lavasrc-plugin",
        assign: (ver: string) => {
          result.lavasrcVersion = ver;
        },
      },
      {
        name: "lavalyrics-plugin",
        metaUrl: "https://maven.lavalink.dev/releases/com/github/topi314/lavalyrics/lavalyrics-plugin/maven-metadata.xml",
        baseUrl: "https://maven.lavalink.dev/releases/com/github/topi314/lavalyrics/lavalyrics-plugin",
        assign: (ver: string) => {
          result.lavalyricsVersion = ver;
        },
      },
    ];

    for (const spec of pluginSpecs) {
      try {
        const ver = await fetchLatestMavenVersion(spec.metaUrl);
        spec.assign(ver);
        const fileName = `${spec.name}-${ver}.jar`;
        const cachedPlugin = join(cacheDir, fileName);
        if (!existsSync(cachedPlugin)) {
          console.log(`Downloading ${fileName}...`);
          await downloadFile(`${spec.baseUrl}/${ver}/${fileName}`, cachedPlugin);
        }
        result.pluginFiles.push(cachedPlugin);
      } catch (err) {
        console.warn(
          `[warn] Could not stage ${spec.name}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  return result;
}

function stageLavalinkIntoDir(
  repoRoot: string,
  stageDir: string,
  cached: CachedLavalinkArtifacts
): void {
  const lavalinkStageDir = join(stageDir, "lavalink");
  const pluginsStageDir = join(lavalinkStageDir, "plugins");
  mkdirSync(pluginsStageDir, { recursive: true });

  if (cached.jarPath && existsSync(cached.jarPath)) {
    copyFileSync(cached.jarPath, join(lavalinkStageDir, "Lavalink.jar"));
  }
  for (const pluginPath of cached.pluginFiles) {
    const fileName = pluginPath.split(/[/\\]/).pop();
    if (fileName && existsSync(pluginPath)) {
      copyFileSync(pluginPath, join(pluginsStageDir, fileName));
    }
  }

  const templateYml = readFileSync(join(repoRoot, "lavalink", "application.yml"), "utf8");
  const portableYml = templateYml
    .replace("address: 0.0.0.0", "address: 127.0.0.1")
    .replace(/url:\s*"\$\{YT_CIPHER_URL:[^}]*\}"/g, 'url: "${YT_CIPHER_URL:}"')
    .replace(
      /customTokenEndpoint:\s*"\$\{SPOTIFY_TOKEN_ENDPOINT:[^}]*\}"/g,
      'customTokenEndpoint: "${SPOTIFY_TOKEN_ENDPOINT:}"'
    )
    .replace(/\$\{YT_PLUGIN_VERSION:[^}]+\}/g, `\${YT_PLUGIN_VERSION:${cached.ytVersion}}`)
    .replace(/\$\{LAVASRC_PLUGIN_VERSION:[^}]+\}/g, `\${LAVASRC_PLUGIN_VERSION:${cached.lavasrcVersion}}`)
    .replace(/\$\{LAVALYRICS_PLUGIN_VERSION:[^}]+\}/g, `\${LAVALYRICS_PLUGIN_VERSION:${cached.lavalyricsVersion}}`);

  writeFileSync(join(lavalinkStageDir, "application.yml"), portableYml, "utf8");
}

function prepareWindowsIcon(repoRoot: string, cacheRoot: string): string | null {
  const faviconPng = join(repoRoot, "docs", "assets", "favicon.png");
  if (!existsSync(faviconPng)) return null;
  mkdirSync(cacheRoot, { recursive: true });
  const icoPath = join(cacheRoot, "cadence.ico");
  const pngBytes = new Uint8Array(readFileSync(faviconPng));
  writeFileSync(icoPath, buildPngIco(pngBytes));
  return icoPath;
}

function buildReadmeText(spec: PortableTargetSpec, version: string): string {
  const header = `Cadence Portable (${spec.platform} ${spec.arch}) - v${version}`;
  const divider = "=".repeat(header.length);

  if (spec.platform === "windows") {
    return [
      header,
      divider,
      "",
      "Quick Start (Windows):",
      "1. Extract this entire folder somewhere writable (for example, C:\\Cadence).",
      "2. Double-click Cadence.exe. One unified executable starts the Manager, Tray icon, Lavalink, and Cadence.",
      "   (If Windows SmartScreen warns about an unsigned app, click 'More info' -> 'Run anyway'.)",
      "3. The Manager Dashboard opens at http://127.0.0.1:8787.",
      "4. If Java 17+ is not installed, click 'Install Portable Java 21' inside the Manager Dashboard.",
      "5. Complete Discord setup in the Manager Configuration card or at http://localhost:8000.",
      "",
      "Notes:",
      "- 32-bit x86 Windows is unsupported by Bun and modern Lavalink v4 (use 64-bit x86-64 or ARM64).",
      "- All state, SQLite backups, and settings are stored in data\\ and .env inside this folder.",
      "",
    ].join("\r\n");
  }

  if (spec.platform === "mac") {
    return [
      header,
      divider,
      "",
      "Quick Start (macOS):",
      "1. Extract this folder somewhere writable (for example, ~/Applications/Cadence).",
      "2. If macOS Gatekeeper blocks an unsigned binary, run this once in Terminal inside the folder:",
      "   xattr -dr com.apple.quarantine .",
      "3. Double-click Cadence.command (or run ./cadence in Terminal).",
      "4. The Manager Dashboard opens at http://127.0.0.1:8787.",
      "5. If Java 17+ is not installed, click 'Install Portable Java 21' in the Manager Dashboard.",
      "6. Complete Discord setup in the Manager Configuration card or at http://localhost:8000.",
      "",
      "Notes:",
      "- All state, SQLite backups, and settings live in data/ and .env inside this folder.",
      "- Login autostart installs ~/Library/LaunchAgents/com.cadence.portable.plist.",
      "",
    ].join("\n");
  }

  return [
    header,
    divider,
    "",
    "Quick Start (Linux):",
    "1. Extract this archive somewhere writable (for example, ~/cadence).",
    "2. Run ./start-cadence.sh (or ./cadence) in your terminal.",
    "   If permissions were stripped during extraction, run: chmod +x cadence start-cadence.sh",
    "3. Open the Manager Dashboard at http://127.0.0.1:8787.",
    "4. If Java 17+ is not installed, click 'Install Portable Java 21' in the Manager Dashboard.",
    "5. Complete Discord setup in the Manager Configuration card or at http://localhost:8000.",
    "",
    "Notes:",
    "- 32-bit x86 Linux is unsupported by Bun and modern Lavalink v4 (use x86-64 or ARM64).",
    "- Login autostart writes ~/.config/autostart/cadence-portable.desktop.",
    "",
  ].join("\n");
}

function buildUnixLauncherScript(): string {
  return [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    'DIR="$(cd "$(dirname "$0")" && pwd)"',
    'cd "$DIR"',
    'exec "$DIR/cadence" "$@"',
    "",
  ].join("\n");
}

function compileTargetBinary(
  repoRoot: string,
  spec: PortableTargetSpec,
  outBinaryPath: string,
  version: string,
  icoPath: string | null
): void {
  const numericVersion = `${version.replace(/[^0-9.].*$/, "") || "0.3.2"}.0`;
  const baseArgs = [
    "bun",
    "build",
    "windows/entry.ts",
    "--compile",
    `--target=${spec.bunTarget}`,
    "--outfile",
    outBinaryPath,
  ];

  if (spec.platform !== "windows") {
    runCommand(baseArgs, repoRoot);
    return;
  }

  const winArgs = [
    ...baseArgs,
    "--windows-hide-console",
    "--windows-title=Cadence",
    "--windows-publisher=Cadence",
    `--windows-version=${numericVersion}`,
  ];
  if (icoPath) {
    winArgs.push(`--windows-icon=${icoPath}`);
  }

  console.log(`> ${winArgs.join(" ")}`);
  const attempt = Bun.spawnSync(winArgs, {
    cwd: repoRoot,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (attempt.exitCode === 0) return;

  if (icoPath) {
    console.warn("[warn] Retrying Windows compile without --windows-icon...");
    const noIconArgs = winArgs.filter((a) => !a.startsWith("--windows-icon="));
    const retryNoIcon = Bun.spawnSync(noIconArgs, {
      cwd: repoRoot,
      stdout: "inherit",
      stderr: "inherit",
    });
    if (retryNoIcon.exitCode === 0) return;
  }

  console.warn("[warn] Retrying Windows compile with base flags...");
  runCommand(baseArgs, repoRoot);
}

export async function runBuildPortableCli(argv: string[]): Promise<void> {
  const opts = parseCliArgs(argv);
  const repoRoot = resolve(import.meta.dir, "..");
  const version = typeof pkg.version === "string" ? pkg.version : "0.3.2";
  const cacheRoot = join(opts.outDir, ".cache");
  const lavalinkCacheDir = join(cacheRoot, "lavalink");

  mkdirSync(opts.outDir, { recursive: true });

  // 1. Build web frontend once
  if (!opts.skipWebBuild) {
    runCommand(["bun", "run", "build:web"], repoRoot);
  }
  const webDistSrc = join(repoRoot, "web", "dist");
  if (!existsSync(webDistSrc)) {
    throw new Error("web/dist does not exist. Run without --skip-web-build or build web first.");
  }

  // 2. Prepare shared Lavalink & icon cache once across all requested targets
  const cachedLavalink = await prepareLavalinkCache(
    repoRoot,
    lavalinkCacheDir,
    opts.skipLavalinkDownload
  );
  const needsWindowsIcon = opts.targets.some((t) => t.platform === "windows");
  const icoPath = needsWindowsIcon ? prepareWindowsIcon(repoRoot, cacheRoot) : null;

  // 3. Stage and package each target
  for (const spec of opts.targets) {
    const archiveName = formatPortableArchiveName(spec.platform, spec.arch, version);
    const folderName = archiveName.replace(/\.zip$/, "");
    const stageDir = join(opts.outDir, folderName);
    const zipPath = join(opts.outDir, archiveName);

    rmSync(stageDir, { recursive: true, force: true });
    rmSync(zipPath, { force: true });
    mkdirSync(stageDir, { recursive: true });
    mkdirSync(join(stageDir, "data"), { recursive: true });
    mkdirSync(join(stageDir, "logs"), { recursive: true });

    cpSync(webDistSrc, join(stageDir, "web", "dist"), { recursive: true });

    const outBinaryPath = join(stageDir, spec.binaryName);
    compileTargetBinary(repoRoot, spec, outBinaryPath, version, icoPath);

    if (spec.launcherName) {
      const launcherPath = join(stageDir, spec.launcherName);
      writeFileSync(launcherPath, buildUnixLauncherScript(), "utf8");
      try {
        chmodSync(outBinaryPath, 0o755);
        chmodSync(launcherPath, 0o755);
      } catch {
        // Windows host ignores POSIX mode bits; CI Linux/macOS runners preserve them in zip.
      }
    }

    stageLavalinkIntoDir(repoRoot, stageDir, cachedLavalink);
    copyFileSync(join(repoRoot, ".env.example"), join(stageDir, ".env.example"));
    writeFileSync(join(stageDir, "README.txt"), buildReadmeText(spec, version), "utf8");

    if (process.platform === "win32") {
      const psStage = stageDir.replace(/'/g, "''");
      const psZip = zipPath.replace(/'/g, "''");
      runCommand(
        [
          "powershell.exe",
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-Command",
          `Compress-Archive -LiteralPath '${psStage}' -DestinationPath '${psZip}' -CompressionLevel Optimal -Force`,
        ],
        repoRoot
      );
    } else {
      runCommand(["zip", "-r", "-y", zipPath, folderName], opts.outDir);
    }

    console.log(`Built ${spec.id}: ${zipPath}`);
  }
}

if (import.meta.main) {
  runBuildPortableCli(process.argv.slice(2)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
