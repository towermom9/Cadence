import {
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

interface BuildCliOptions {
  skipWebBuild: boolean;
  skipLavalinkDownload: boolean;
  skipTray: boolean;
  outDir: string;
}

function parseCliArgs(argv: string[]): BuildCliOptions {
  let skipWebBuild = false;
  let skipLavalinkDownload = false;
  let skipTray = false;
  let outDir = "dist";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--skip-web-build") {
      skipWebBuild = true;
    } else if (arg === "--skip-lavalink-download") {
      skipLavalinkDownload = true;
    } else if (arg === "--skip-tray") {
      skipTray = true;
    } else if (arg === "--out" && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg.startsWith("--out=")) {
      outDir = arg.slice(6);
    }
  }

  return {
    skipWebBuild,
    skipLavalinkDownload,
    skipTray,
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
  // Prefer snapshot timestamped build value if present, else <release> or <latest>.
  const snapshotVal = xml.match(/<snapshotVersion>[\s\S]*?<extension>jar<\/extension>[\s\S]*?<value>([^<]+)<\/value>/);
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

async function stageLavalink(
  repoRoot: string,
  stageDir: string,
  cacheDir: string,
  skipDownload: boolean
): Promise<void> {
  const lavalinkStageDir = join(stageDir, "lavalink");
  const pluginsStageDir = join(lavalinkStageDir, "plugins");
  mkdirSync(pluginsStageDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });

  let ytVersion = "e41dd95f8bd134b51e75080fb28cc805fecb431a";
  let lavasrcVersion = "4.8.3";
  let lavalyricsVersion = "1.1.0";

  const repoJar = join(repoRoot, "lavalink", "Lavalink.jar");
  const cachedJar = join(cacheDir, "Lavalink.jar");
  const destJar = join(lavalinkStageDir, "Lavalink.jar");

  if (existsSync(repoJar)) {
    copyFileSync(repoJar, destJar);
  } else if (existsSync(cachedJar)) {
    copyFileSync(cachedJar, destJar);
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
    copyFileSync(cachedJar, destJar);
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
          ytVersion = ver;
        },
      },
      {
        name: "lavasrc-plugin",
        metaUrl: "https://maven.lavalink.dev/releases/com/github/topi314/lavasrc/lavasrc-plugin/maven-metadata.xml",
        baseUrl: "https://maven.lavalink.dev/releases/com/github/topi314/lavasrc/lavasrc-plugin",
        assign: (ver: string) => {
          lavasrcVersion = ver;
        },
      },
      {
        name: "lavalyrics-plugin",
        metaUrl: "https://maven.lavalink.dev/releases/com/github/topi314/lavalyrics/lavalyrics-plugin/maven-metadata.xml",
        baseUrl: "https://maven.lavalink.dev/releases/com/github/topi314/lavalyrics/lavalyrics-plugin",
        assign: (ver: string) => {
          lavalyricsVersion = ver;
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
        copyFileSync(cachedPlugin, join(pluginsStageDir, fileName));
      } catch (err) {
        console.warn(
          `[warn] Could not stage ${spec.name}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  // Transform lavalink/application.yml into portable loopback configuration without Docker hostnames.
  const templateYml = readFileSync(join(repoRoot, "lavalink", "application.yml"), "utf8");
  const portableYml = templateYml
    .replace("address: 0.0.0.0", "address: 127.0.0.1")
    .replace(
      /url:\s*"\$\{YT_CIPHER_URL:[^}]*\}"/g,
      'url: "${YT_CIPHER_URL:}"'
    )
    .replace(
      /customTokenEndpoint:\s*"\$\{SPOTIFY_TOKEN_ENDPOINT:[^}]*\}"/g,
      'customTokenEndpoint: "${SPOTIFY_TOKEN_ENDPOINT:}"'
    )
    .replace(
      /\$\{YT_PLUGIN_VERSION:[^}]+\}/g,
      `\${YT_PLUGIN_VERSION:${ytVersion}}`
    )
    .replace(
      /\$\{LAVASRC_PLUGIN_VERSION:[^}]+\}/g,
      `\${LAVASRC_PLUGIN_VERSION:${lavasrcVersion}}`
    )
    .replace(
      /\$\{LAVALYRICS_PLUGIN_VERSION:[^}]+\}/g,
      `\${LAVALYRICS_PLUGIN_VERSION:${lavalyricsVersion}}`
    );

  writeFileSync(join(lavalinkStageDir, "application.yml"), portableYml, "utf8");
}

function buildReadmeText(version: string): string {
  return [
    `Cadence Portable for Windows (v${version})`,
    "==========================================",
    "",
    "Quick Start:",
    "1. Extract this entire folder somewhere writable (for example, C:\\Cadence).",
    "2. Double-click Cadence.exe to start the system tray app, Lavalink, and Cadence.",
    "   (If Cadence.exe was omitted from a custom build, run cadence-manager.exe.)",
    "3. Your browser opens the Manager Dashboard at http://127.0.0.1:8787.",
    "4. If Java 17+ is not installed on your PC, click 'Install Portable Java 21' in the Manager UI.",
    "5. Configure your Discord Bot Token and OAuth credentials in the Configuration tab (or .env),",
    "   or complete the Cadence Web Setup Wizard at http://localhost:8000.",
    "",
    "Portable Data & Backups:",
    "- All database files, playlists, sessions, and manager settings live in the data\\ folder.",
    "- Logs are written to logs\\ (secrets and tokens are automatically redacted).",
    "- Move or copy the whole folder to migrate Cadence to another Windows machine.",
    "- Use the Manager UI 'Backup Database' button before upgrading to save a timestamped SQLite backup.",
    "",
  ].join("\r\n");
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  const repoRoot = resolve(import.meta.dir, "..");
  const version = typeof pkg.version === "string" ? pkg.version : "0.3.1";
  const folderName = `Cadence-v${version}-windows-portable`;
  const stageDir = join(opts.outDir, folderName);
  const cacheDir = join(opts.outDir, ".cache", "lavalink");
  const zipPath = join(opts.outDir, `${folderName}.zip`);

  mkdirSync(opts.outDir, { recursive: true });
  rmSync(stageDir, { recursive: true, force: true });
  rmSync(zipPath, { force: true });
  mkdirSync(stageDir, { recursive: true });
  mkdirSync(join(stageDir, "data"), { recursive: true });
  mkdirSync(join(stageDir, "logs"), { recursive: true });

  // 1. Web frontend build
  if (!opts.skipWebBuild) {
    runCommand(["bun", "run", "build:web"], repoRoot);
  }
  const webDistSrc = join(repoRoot, "web", "dist");
  if (!existsSync(webDistSrc)) {
    throw new Error("web/dist does not exist. Run without --skip-web-build or build web first.");
  }
  cpSync(webDistSrc, join(stageDir, "web", "dist"), { recursive: true });

  // 2. Compile standalone Windows executables for Cadence Server and Manager
  runCommand(
    [
      "bun",
      "build",
      "server/index.ts",
      "--compile",
      "--target=bun-windows-x64",
      "--outfile",
      join(stageDir, "cadence-server.exe"),
    ],
    repoRoot
  );
  runCommand(
    [
      "bun",
      "build",
      "windows/manager.ts",
      "--compile",
      "--target=bun-windows-x64",
      "--outfile",
      join(stageDir, "cadence-manager.exe"),
    ],
    repoRoot
  );

  // 3. Publish Windows Tray launcher (graceful fallback if dotnet is unavailable)
  if (!opts.skipTray) {
    const trayOutDir = join(opts.outDir, ".tmp-tray");
    rmSync(trayOutDir, { recursive: true, force: true });
    try {
      const probe = Bun.spawnSync(["dotnet", "--version"], { stdout: "pipe", stderr: "pipe" });
      if (probe.exitCode !== 0) {
        console.warn("[warn] dotnet SDK not available; skipping Cadence.exe tray launcher.");
      } else {
        runCommand(
          [
            "dotnet",
            "publish",
            "windows/tray/CadenceTray.csproj",
            "-c",
            "Release",
            "-r",
            "win-x64",
            "--self-contained",
            "true",
            "-p:PublishSingleFile=true",
            "-o",
            trayOutDir,
          ],
          repoRoot
        );
        const builtTrayExe = join(trayOutDir, "Cadence.exe");
        if (existsSync(builtTrayExe)) {
          copyFileSync(builtTrayExe, join(stageDir, "Cadence.exe"));
        } else {
          console.warn("[warn] Cadence.exe was not emitted by dotnet publish.");
        }
      }
    } catch (err) {
      console.warn(
        `[warn] Tray build skipped due to error: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      rmSync(trayOutDir, { recursive: true, force: true });
    }
  }

  // 4. Stage Lavalink & plugins
  await stageLavalink(repoRoot, stageDir, cacheDir, opts.skipLavalinkDownload);

  // 5. Stage .env.example & README-WINDOWS.txt
  copyFileSync(join(repoRoot, ".env.example"), join(stageDir, ".env.example"));
  writeFileSync(join(stageDir, "README-WINDOWS.txt"), buildReadmeText(version), "utf8");

  // 6. Compress portable archive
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
    runCommand(["zip", "-r", zipPath, folderName], opts.outDir);
  }

  console.log(`Portable Windows build complete:`);
  console.log(`  Folder: ${stageDir}`);
  console.log(`  Zip:    ${zipPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
