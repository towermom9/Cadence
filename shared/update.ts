export const DEFAULT_UPDATE_REPO = "towermom9/Cadence";
export const UPDATE_CHECK_TTL_MS = 6 * 60 * 60 * 1000;

export interface UpdateStatusDTO {
  status: "idle" | "checking" | "available" | "up_to_date" | "error";
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  assetName: string | null;
  assetDownloadUrl: string | null;
  publishedAt: string | null;
  releaseNotes: string | null;
  checkedAt: string | null;
  error: string | null;
}

/**
 * Strip whitespace and any leading `v` prefix from a semantic version string.
 */
export function normalizeSemver(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemver(raw: string): ParsedSemver | null {
  const clean = normalizeSemver(raw).split("+")[0] ?? "";
  const match = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".").filter(Boolean) : [],
  };
}

/**
 * Compare two semantic versions (`-1` if a < b, `0` if equal, `1` if a > b).
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    const na = normalizeSemver(a);
    const nb = normalizeSemver(b);
    return na === nb ? 0 : na > nb ? 1 : -1;
  }

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;

  const maxLen = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < maxLen; i++) {
    const segA = pa.prerelease[i];
    const segB = pb.prerelease[i];
    if (segA === undefined) return -1;
    if (segB === undefined) return 1;
    if (segA === segB) continue;

    const numA = /^\d+$/.test(segA) ? Number(segA) : null;
    const numB = /^\d+$/.test(segB) ? Number(segB) : null;
    if (numA !== null && numB !== null) {
      return numA > numB ? 1 : -1;
    }
    if (numA !== null) return -1;
    if (numB !== null) return 1;
    return segA > segB ? 1 : -1;
  }

  return 0;
}

/**
 * Map runtime platform and architecture into the expected GitHub Release zip filename.
 */
export function resolvePortableAssetName(
  platform: string,
  arch: string,
  version: string
): string {
  const p = platform.toLowerCase();
  const mappedPlatform =
    p === "win32" || p === "windows"
      ? "windows"
      : p === "darwin" || p === "mac" || p === "macos"
        ? "mac"
        : "linux";
  const a = arch.toLowerCase();
  const mappedArch = a === "arm64" || a === "aarch64" ? "arm64" : "x86-64";
  const cleanVersion = normalizeSemver(version) || "0.0.0";
  return `Cadence_${mappedPlatform}_${mappedArch}-v${cleanVersion}.zip`;
}

/**
 * Extract a concise plain-text summary line from GitHub release markdown notes.
 */
export function summarizeReleaseNotes(
  body: string | null | undefined,
  maxLen = 220
): string | null {
  if (!body || typeof body !== "string") return null;

  const lines = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (line.startsWith("#") || line.startsWith("|") || line.startsWith(">") || line === "---") {
      continue;
    }
    const cleaned = line
      .replace(/^[-*+]\s+/, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[`*_~]/g, "")
      .replace(/\u2014/g, " - ")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleaned) continue;
    if (cleaned.length <= maxLen) return cleaned;
    return `${cleaned.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...`;
  }

  return null;
}

/**
 * Create a clean initial update status state before the first check runs.
 */
export function createInitialUpdateStatus(currentVersion: string): UpdateStatusDTO {
  return {
    status: "idle",
    currentVersion: normalizeSemver(currentVersion) || currentVersion,
    latestVersion: null,
    updateAvailable: false,
    releaseUrl: null,
    assetName: null,
    assetDownloadUrl: null,
    publishedAt: null,
    releaseNotes: null,
    checkedAt: null,
    error: null,
  };
}

function getRuntimePlatformArch(): { platform: string; arch: string } {
  const proc = (globalThis as { process?: { platform?: string; arch?: string } }).process;
  return {
    platform: typeof proc?.platform === "string" ? proc.platform : "linux",
    arch: typeof proc?.arch === "string" ? proc.arch : "x64",
  };
}

/**
 * Parse a GitHub `/releases/latest` JSON payload into a normalized UpdateStatusDTO.
 */
export function parseGitHubReleasePayload(
  currentVersion: string,
  payload: unknown,
  platform: string = getRuntimePlatformArch().platform,
  arch: string = getRuntimePlatformArch().arch,
  checkedAt: string = new Date().toISOString()
): UpdateStatusDTO {
  const cleanCurrent = normalizeSemver(currentVersion) || currentVersion;
  const obj = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const tagName = typeof obj.tag_name === "string" ? obj.tag_name : "";
  const latestVersion = normalizeSemver(tagName);

  if (!latestVersion) {
    return {
      ...createInitialUpdateStatus(cleanCurrent),
      status: "error",
      checkedAt,
      error: "Latest GitHub release response did not contain a valid tag name.",
    };
  }

  const updateAvailable = compareSemver(latestVersion, cleanCurrent) > 0;
  const expectedAsset = resolvePortableAssetName(platform, arch, latestVersion);
  const assets = Array.isArray(obj.assets) ? obj.assets : [];
  const matchedAsset = assets.find((item) => {
    if (!item || typeof item !== "object") return false;
    return (item as { name?: unknown }).name === expectedAsset;
  }) as { name?: unknown; browser_download_url?: unknown } | undefined;

  const releaseUrl =
    typeof obj.html_url === "string" && obj.html_url.startsWith("https://")
      ? obj.html_url
      : null;
  const assetDownloadUrl =
    typeof matchedAsset?.browser_download_url === "string" &&
    matchedAsset.browser_download_url.startsWith("https://")
      ? matchedAsset.browser_download_url
      : null;

  return {
    status: updateAvailable ? "available" : "up_to_date",
    currentVersion: cleanCurrent,
    latestVersion,
    updateAvailable,
    releaseUrl,
    assetName: expectedAsset,
    assetDownloadUrl,
    publishedAt: typeof obj.published_at === "string" ? obj.published_at : null,
    releaseNotes: summarizeReleaseNotes(typeof obj.body === "string" ? obj.body : null),
    checkedAt,
    error: null,
  };
}

/**
 * Query GitHub Releases for the latest Cadence version without throwing on network/HTTP failures.
 */
export async function checkGitHubLatestRelease(options: {
  currentVersion: string;
  repo?: string;
  platform?: string;
  arch?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<UpdateStatusDTO> {
  const cleanCurrent = normalizeSemver(options.currentVersion) || options.currentVersion;
  const candidateRepo = (options.repo ?? DEFAULT_UPDATE_REPO).trim();
  const repo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(candidateRepo)
    ? candidateRepo
    : DEFAULT_UPDATE_REPO;
  const checkedAt = new Date().toISOString();
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1000, Math.min(30000, options.timeoutMs ?? 8000));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": `Cadence/${cleanCurrent}`,
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ...createInitialUpdateStatus(cleanCurrent),
        status: "error",
        checkedAt,
        error: `GitHub update check failed (HTTP ${res.status}).`,
      };
    }

    const payload = await res.json();
    return parseGitHubReleasePayload(
      cleanCurrent,
      payload,
      options.platform,
      options.arch,
      checkedAt
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.name === "AbortError"
          ? "Update check timed out."
          : err.message
        : String(err);
    return {
      ...createInitialUpdateStatus(cleanCurrent),
      status: "error",
      checkedAt,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}
