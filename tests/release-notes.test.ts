import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildGitHubReleaseBody,
  extractReleaseNotes,
} from "../scripts/extract-release-notes";

const SAMPLE_CHANGELOG = `# Changelog

## [0.3.2] - 2026-12-09

- Unified portable binary across Windows, macOS, and Linux:
  - Single \`Cadence.exe\` on Windows with built-in system tray.
- Automated GitHub Releases with \`SHA256SUMS.txt\`.

## [0.3.1]

- Added Next-Track Audio Pre-Caching.

## [0.3.0] - 2026-12-09

- Fixed RBAC and queue edge cases.
`;

describe("scripts/extract-release-notes", () => {
  test("extracts exact release notes for dated and undated headings", () => {
    const notes32 = extractReleaseNotes(SAMPLE_CHANGELOG, "0.3.2");
    expect(notes32).toContain("- Unified portable binary across Windows, macOS, and Linux:");
    expect(notes32).toContain("  - Single `Cadence.exe` on Windows with built-in system tray.");
    expect(notes32).toContain("- Automated GitHub Releases with `SHA256SUMS.txt`.");
    expect(notes32).not.toContain("0.3.1");
    expect(notes32).not.toContain("Next-Track Audio Pre-Caching");

    // Works with leading 'v' and undated headings
    const notes31 = extractReleaseNotes(SAMPLE_CHANGELOG, "v0.3.1");
    expect(notes31).toBe("- Added Next-Track Audio Pre-Caching.");

    // Returns empty string when version does not exist
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, "9.9.9")).toBe("");
  });

  test("builds GitHub release body with all 6 portable archives, 32-bit note, and GHCR tags", () => {
    const body = buildGitHubReleaseBody(SAMPLE_CHANGELOG, "0.3.2");
    expect(body).toContain("## What's Changed");
    expect(body).toContain("- Unified portable binary across Windows, macOS, and Linux:");
    expect(body).toContain("Cadence_windows_x86-64-v0.3.2.zip");
    expect(body).toContain("Cadence_windows_arm64-v0.3.2.zip");
    expect(body).toContain("Cadence_mac_x86-64-v0.3.2.zip");
    expect(body).toContain("Cadence_mac_arm64-v0.3.2.zip");
    expect(body).toContain("Cadence_linux_x86-64-v0.3.2.zip");
    expect(body).toContain("Cadence_linux_arm64-v0.3.2.zip");
    expect(body).toContain("SHA256SUMS.txt");
    expect(body).toContain("32-bit `x86`");
    expect(body).toContain("ghcr.io/towermom9/cadence:v0.3.2");
    expect(body).toContain("ghcr.io/towermom9/cadence-lavalink:v0.3.2");
    expect(body).not.toContain("\u2014");
  });

  test("extracts real v0.3.1 notes cleanly from repository CHANGELOG.md", () => {
    const changelog = readFileSync(resolve(import.meta.dir, "../CHANGELOG.md"), "utf8");
    const notes = extractReleaseNotes(changelog, "0.3.1");
    expect(notes).toContain("Next-Track Audio Pre-Caching");
    expect(notes).not.toContain("## [0.3.0]");
  });
});
