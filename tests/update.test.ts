import { describe, expect, test } from "bun:test";
import {
  checkGitHubLatestRelease,
  compareSemver,
  createInitialUpdateStatus,
  normalizeSemver,
  parseGitHubReleasePayload,
  resolvePortableAssetName,
  summarizeReleaseNotes,
} from "../shared/update";

describe("shared/update auto-update helpers", () => {
  test("normalizeSemver and compareSemver handle v-prefixes, numbers, and prereleases", () => {
    expect(normalizeSemver(" v0.3.7 ")).toBe("0.3.7");
    expect(compareSemver("0.3.8", "0.3.7")).toBe(1);
    expect(compareSemver("v0.3.10", "v0.3.9")).toBe(1);
    expect(compareSemver("0.3.7", "v0.3.7")).toBe(0);
    expect(compareSemver("0.3.6", "0.3.7")).toBe(-1);
    expect(compareSemver("0.3.7", "0.3.7-rc.1")).toBe(1);
    expect(compareSemver("0.3.7-rc.2", "0.3.7-rc.1")).toBe(1);
  });

  test("resolvePortableAssetName maps OS and CPU arch to exact release archive names", () => {
    expect(resolvePortableAssetName("win32", "x64", "v0.3.7")).toBe(
      "Cadence_windows_x86-64-v0.3.7.zip"
    );
    expect(resolvePortableAssetName("win32", "arm64", "0.3.7")).toBe(
      "Cadence_windows_arm64-v0.3.7.zip"
    );
    expect(resolvePortableAssetName("darwin", "x64", "0.3.7")).toBe(
      "Cadence_mac_x86-64-v0.3.7.zip"
    );
    expect(resolvePortableAssetName("darwin", "arm64", "0.3.7")).toBe(
      "Cadence_mac_arm64-v0.3.7.zip"
    );
    expect(resolvePortableAssetName("linux", "x64", "0.3.7")).toBe(
      "Cadence_linux_x86-64-v0.3.7.zip"
    );
    expect(resolvePortableAssetName("linux", "aarch64", "0.3.7")).toBe(
      "Cadence_linux_arm64-v0.3.7.zip"
    );
  });

  test("summarizeReleaseNotes strips headings, markdown formatting, and em-dashes", () => {
    const body = [
      "## What's Changed",
      "",
      "- Added **auto-update checks** (`Cadence Manager`) \u2014 see [docs](https://example.com)",
      "",
      "| Col | Val |",
    ].join("\n");

    const summary = summarizeReleaseNotes(body);
    expect(summary).toBe("Added auto-update checks (Cadence Manager) - see docs");
    expect(summary).not.toContain("\u2014");
    expect(summarizeReleaseNotes("## Only Headings")).toBeNull();
  });

  test("parseGitHubReleasePayload detects available update and matches platform asset", () => {
    const payload = {
      tag_name: "v0.3.8",
      html_url: "https://github.com/towermom9/Cadence/releases/tag/v0.3.8",
      published_at: "2026-12-10T00:00:00Z",
      body: "## What's Changed\n\n- Added automatic update banner.\n",
      assets: [
        {
          name: "Cadence_windows_x86-64-v0.3.8.zip",
          browser_download_url:
            "https://github.com/towermom9/Cadence/releases/download/v0.3.8/Cadence_windows_x86-64-v0.3.8.zip",
        },
      ],
    };

    const parsed = parseGitHubReleasePayload(
      "0.3.7",
      payload,
      "win32",
      "x64",
      "2026-12-10T01:00:00.000Z"
    );
    expect(parsed.status).toBe("available");
    expect(parsed.updateAvailable).toBe(true);
    expect(parsed.latestVersion).toBe("0.3.8");
    expect(parsed.assetName).toBe("Cadence_windows_x86-64-v0.3.8.zip");
    expect(parsed.assetDownloadUrl).toBe(
      "https://github.com/towermom9/Cadence/releases/download/v0.3.8/Cadence_windows_x86-64-v0.3.8.zip"
    );
    expect(parsed.releaseNotes).toBe("Added automatic update banner.");

    const sameVersion = parseGitHubReleasePayload("0.3.8", payload, "win32", "x64");
    expect(sameVersion.status).toBe("up_to_date");
    expect(sameVersion.updateAvailable).toBe(false);
  });

  test("checkGitHubLatestRelease handles HTTP errors and network failures gracefully", async () => {
    const mockErrFetch = (async () =>
      new Response("rate limited", { status: 403 })) as unknown as typeof fetch;
    const rateLimited = await checkGitHubLatestRelease({
      currentVersion: "0.3.7",
      fetchImpl: mockErrFetch,
    });
    expect(rateLimited.status).toBe("error");
    expect(rateLimited.updateAvailable).toBe(false);
    expect(rateLimited.error).toContain("HTTP 403");

    const mockThrowFetch = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const netFailed = await checkGitHubLatestRelease({
      currentVersion: "0.3.7",
      fetchImpl: mockThrowFetch,
    });
    expect(netFailed.status).toBe("error");
    expect(netFailed.error).toBe("network down");

    const initial = createInitialUpdateStatus("v0.3.7");
    expect(initial.status).toBe("idle");
    expect(initial.currentVersion).toBe("0.3.7");
  });
});
