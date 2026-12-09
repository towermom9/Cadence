import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const PORTABLE_ARCHIVE_TARGETS = [
  {
    platform: "windows",
    arch: "x86-64",
    osLabel: "Windows (64-bit x86-64)",
    launcher: "`Cadence.exe`",
  },
  {
    platform: "windows",
    arch: "arm64",
    osLabel: "Windows (ARM64)",
    launcher: "`Cadence.exe`",
  },
  {
    platform: "mac",
    arch: "x86-64",
    osLabel: "macOS (Intel x86-64)",
    launcher: "`Cadence.app` / `Cadence.command`",
  },
  {
    platform: "mac",
    arch: "arm64",
    osLabel: "macOS (Apple Silicon ARM64)",
    launcher: "`Cadence.app` / `Cadence.command`",
  },
  {
    platform: "linux",
    arch: "x86-64",
    osLabel: "Linux Desktop (64-bit x86-64)",
    launcher: "`cadence` / `start-cadence.sh`",
  },
  {
    platform: "linux",
    arch: "arm64",
    osLabel: "Linux Desktop (ARM64)",
    launcher: "`cadence` / `start-cadence.sh`",
  },
] as const;

function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, "");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extracts the exact release section under `## [<version>]` (with or without
 * a trailing `- YYYY-MM-DD` date) from `CHANGELOG.md` up to the next `## [` heading.
 */
export function extractReleaseNotes(changelogMarkdown: string, version: string): string {
  const cleanVersion = normalizeVersion(version);
  if (!cleanVersion) return "";

  const headingPattern = new RegExp(
    `^##\\s+\\[v?${escapeRegExp(cleanVersion)}\\](?:\\s*-\\s*.*)?$`
  );
  const lines = changelogMarkdown.split(/\r?\n/);

  let capturing = false;
  const captured: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!capturing) {
      if (headingPattern.test(trimmed)) {
        capturing = true;
      }
      continue;
    }

    if (/^##\s+\[/.test(trimmed)) {
      break;
    }
    captured.push(line);
  }

  return captured.join("\n").trim();
}

/**
 * Builds the full GitHub Release body combining the extracted `CHANGELOG.md`
 * release notes with the Portable Edition download table and Docker GHCR tags.
 */
export function buildGitHubReleaseBody(changelogMarkdown: string, version: string): string {
  const cleanVersion = normalizeVersion(version);
  const notes = extractReleaseNotes(changelogMarkdown, cleanVersion);
  const changelogSection = notes || `- Release \`v${cleanVersion}\``;

  const tableRows = PORTABLE_ARCHIVE_TARGETS.map((entry) => {
    const filename = `Cadence_${entry.platform}_${entry.arch}-v${cleanVersion}.zip`;
    return `| ${entry.osLabel} | \`${filename}\` | ${entry.launcher} |`;
  }).join("\n");

  return [
    "## What's Changed",
    "",
    changelogSection,
    "",
    "## Desktop App Downloads (Windows, macOS & Linux Desktop)",
    "",
    "Native Tauri v2 desktop window + System Tray bundles for **Cadence Manager** (with Lavalink v4 config, automatic update checks, and close-to-tray). Every archive extracts to a clean `Cadence/` folder (without a version number in the directory name), so upgrading in place preserves your `data/`, `.env`, and `jre/`. Verify integrity against `SHA256SUMS.txt`.",
    "",
    "| Platform | Archive | Entrypoint |",
    "|----------|---------|------------|",
    tableRows,
    "",
    "> **Note on 32-bit x86 & Linux Servers:** 32-bit `x86` systems are unsupported because Bun and modern Lavalink v4 (Java 17+) require 64-bit (`x86-64` or `arm64`). For headless Linux servers or VPS hosting without a desktop GUI, use **Docker Compose** below instead.",
    "",
    "## Linux Server / Docker Images (GHCR)",
    "",
    `- \`ghcr.io/towermom9/cadence:v${cleanVersion}\` (also tagged \`${cleanVersion}\` and \`latest\`)`,
    `- \`ghcr.io/towermom9/cadence-lavalink:v${cleanVersion}\` (also tagged \`${cleanVersion}\` and \`latest\`)`,
  ].join("\n");
}

function parseCliArgs(argv: string[]): { version?: string; out?: string } {
  let version: string | undefined;
  let out: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--version" && i + 1 < argv.length) {
      version = argv[++i];
    } else if (arg.startsWith("--version=")) {
      version = arg.slice("--version=".length);
    } else if (arg === "--out" && i + 1 < argv.length) {
      out = argv[++i];
    } else if (arg.startsWith("--out=")) {
      out = arg.slice("--out=".length);
    }
  }

  return { version, out };
}

if (import.meta.main) {
  const rootDir = resolve(import.meta.dir, "..");
  const args = parseCliArgs(process.argv.slice(2));
  const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8")) as {
    version: string;
  };
  const version = normalizeVersion(args.version ?? pkg.version);
  const changelog = readFileSync(resolve(rootDir, "CHANGELOG.md"), "utf8");
  const body = buildGitHubReleaseBody(changelog, version);

  if (args.out) {
    const outPath = resolve(args.out);
    writeFileSync(outPath, `${body}\n`, "utf8");
    console.log(`[Release] Wrote release notes for v${version} to ${outPath}`);
  } else {
    console.log(body);
  }
}
