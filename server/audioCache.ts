import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config";

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const DEFAULT_MAX_ENTRIES = 4;
const DEFAULT_TTL_MS = 15 * 60_000;
const DEFAULT_MAX_SINGLE_ENTRY_BYTES = 24 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const INNERTUBE_TIMEOUT_MS = 8_000;

export interface AdaptiveAudioFormat {
  itag?: number;
  url?: string;
  mimeType?: string;
  bitrate?: number;
  contentLength?: string | number;
  approxDurationMs?: string | number;
}

export interface SelectedAudioFormat {
  itag: number;
  url: string;
  contentType: string;
  bitrate: number;
  contentLength: number | null;
}

export interface CachedAudioEntry {
  key: string;
  videoId: string;
  buffer: Uint8Array;
  contentType: string;
  createdAt: number;
  lastAccessedAt: number;
}

export interface AudioCacheOptions {
  maxTotalBytes?: number;
  maxEntries?: number;
  ttlMs?: number;
  maxSingleEntryBytes?: number;
  internalCallbackUrl?: string;
}

const OPUS_ITAG_PRIORITY: Record<number, number> = {
  251: 300,
  250: 200,
  249: 100,
};

/**
 * Picks the best direct audio-only stream from YouTube Innertube `adaptiveFormats`,
 * preferring WebM/Opus (itags 251 -> 250 -> 249) then MP4/AAC (itag 140), while
 * excluding streams without a direct URL or exceeding `maxBytes`.
 */
export function selectBestAudioFormat(
  formats: readonly AdaptiveAudioFormat[] | null | undefined,
  maxBytes: number
): SelectedAudioFormat | null {
  if (!Array.isArray(formats) || formats.length === 0 || maxBytes <= 0) {
    return null;
  }

  let best: { score: number; bitrate: number; format: SelectedAudioFormat } | null = null;

  for (const raw of formats) {
    if (!raw || typeof raw.url !== "string" || !/^https?:\/\//i.test(raw.url)) {
      continue;
    }

    const mimeRaw = typeof raw.mimeType === "string" ? raw.mimeType.toLowerCase() : "";
    if (!mimeRaw.startsWith("audio/")) {
      continue;
    }

    let parsedLength: number | null = null;
    if (raw.contentLength !== undefined && raw.contentLength !== null && raw.contentLength !== "") {
      const n = Number(raw.contentLength);
      if (!Number.isFinite(n) || n <= 0 || n > maxBytes) {
        continue;
      }
      parsedLength = Math.floor(n);
    }

    const itag = typeof raw.itag === "number" && Number.isFinite(raw.itag) ? raw.itag : 0;
    const bitrate = typeof raw.bitrate === "number" && Number.isFinite(raw.bitrate) ? raw.bitrate : 0;

    const isWebmOpus = mimeRaw.includes("audio/webm") && mimeRaw.includes("opus");
    const isMp4 = mimeRaw.includes("audio/mp4");

    let score = 0;
    let contentType = "audio/webm";
    if (isWebmOpus || itag in OPUS_ITAG_PRIORITY) {
      score = 1000 + (OPUS_ITAG_PRIORITY[itag] ?? 50);
      contentType = "audio/webm";
    } else if (isMp4 || itag === 140) {
      score = itag === 140 ? 600 : 500;
      contentType = "audio/mp4";
    } else {
      continue;
    }

    if (!best || score > best.score || (score === best.score && bitrate > best.bitrate)) {
      best = {
        score,
        bitrate,
        format: {
          itag,
          url: raw.url,
          contentType,
          bitrate,
          contentLength: parsedLength,
        },
      };
    }
  }

  return best?.format ?? null;
}

const INNERTUBE_CLIENTS = [
  {
    name: "ANDROID_VR",
    userAgent:
      "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
    context: {
      client: {
        clientName: "ANDROID_VR",
        clientVersion: "1.60.19",
        deviceMake: "Oculus",
        deviceModel: "Quest 3",
        osName: "Android",
        osVersion: "12L",
        androidSdkVersion: 32,
        hl: "en",
        gl: "US",
      },
    },
  },
  {
    name: "IOS",
    userAgent:
      "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X; en_US)",
    context: {
      client: {
        clientName: "IOS",
        clientVersion: "20.10.4",
        deviceMake: "Apple",
        deviceModel: "iPhone16,2",
        osName: "iOS",
        osVersion: "18.3.2.22D82",
        hl: "en",
        gl: "US",
      },
    },
  },
] as const;

export class NextTrackAudioCache {
  private readonly secret = randomBytes(32);
  private readonly maxTotalBytes: number;
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly maxSingleEntryBytes: number;
  private readonly internalCallbackUrl: string;
  private readonly entries = new Map<string, CachedAudioEntry>();
  private readonly inFlight = new Map<string, Promise<CachedAudioEntry | null>>();
  private currentTotalBytes = 0;

  constructor(options?: AudioCacheOptions) {
    this.maxTotalBytes = Math.max(
      1,
      options?.maxTotalBytes ?? config.audioPrecache.maxMb * 1024 * 1024
    );
    this.maxEntries = Math.max(1, options?.maxEntries ?? DEFAULT_MAX_ENTRIES);
    this.ttlMs = Math.max(1, options?.ttlMs ?? DEFAULT_TTL_MS);
    this.maxSingleEntryBytes = Math.max(
      1,
      options?.maxSingleEntryBytes ?? DEFAULT_MAX_SINGLE_ENTRY_BYTES
    );
    this.internalCallbackUrl = (
      options?.internalCallbackUrl ?? config.audioPrecache.internalCallbackUrl
    ).replace(/\/+$/, "");
  }

  get entryCount(): number {
    return this.entries.size;
  }

  get totalBytes(): number {
    return this.currentTotalBytes;
  }

  signKey(key: string): string {
    return createHmac("sha256", this.secret).update(key).digest("hex");
  }

  verifyKey(key: string, sig: string): boolean {
    if (!key || !sig || !/^[0-9a-f]+$/i.test(sig)) {
      return false;
    }
    const expectedHex = this.signKey(key);
    const expectedBuf = Buffer.from(expectedHex, "utf8");
    const actualBuf = Buffer.from(sig.toLowerCase(), "utf8");
    if (expectedBuf.length !== actualBuf.length) {
      return false;
    }
    return timingSafeEqual(expectedBuf, actualBuf);
  }

  buildSignedUrl(key: string): string {
    const sig = this.signKey(key);
    return `${this.internalCallbackUrl}/api/internal/audio-cache/${encodeURIComponent(key)}?sig=${encodeURIComponent(sig)}`;
  }

  private pruneExpired(now = Date.now()): void {
    for (const [key, entry] of this.entries) {
      if (now - entry.createdAt > this.ttlMs) {
        this.entries.delete(key);
        this.currentTotalBytes = Math.max(0, this.currentTotalBytes - entry.buffer.byteLength);
      }
    }
  }

  getEntry(key: string): CachedAudioEntry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;

    const now = Date.now();
    if (now - entry.createdAt > this.ttlMs) {
      this.entries.delete(key);
      this.currentTotalBytes = Math.max(0, this.currentTotalBytes - entry.buffer.byteLength);
      return null;
    }

    entry.lastAccessedAt = now;
    // Refresh insertion position to maintain O(1) LRU order
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  deleteEntry(key: string): boolean {
    const existing = this.entries.get(key);
    if (!existing) return false;
    this.entries.delete(key);
    this.currentTotalBytes = Math.max(0, this.currentTotalBytes - existing.buffer.byteLength);
    return true;
  }

  storeEntry(videoId: string, buffer: Uint8Array, contentType: string): CachedAudioEntry | null {
    const now = Date.now();
    this.pruneExpired(now);

    if (
      !videoId ||
      buffer.byteLength === 0 ||
      buffer.byteLength > this.maxSingleEntryBytes ||
      buffer.byteLength > this.maxTotalBytes
    ) {
      return null;
    }

    const key = videoId;
    this.deleteEntry(key);

    while (
      this.entries.size >= this.maxEntries ||
      this.currentTotalBytes + buffer.byteLength > this.maxTotalBytes
    ) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      this.deleteEntry(oldestKey);
    }

    const entry: CachedAudioEntry = {
      key,
      videoId,
      buffer,
      contentType,
      createdAt: now,
      lastAccessedAt: now,
    };
    this.entries.set(key, entry);
    this.currentTotalBytes += buffer.byteLength;
    return entry;
  }

  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
    this.currentTotalBytes = 0;
  }

  async prefetchYouTubeAudio(videoId: string): Promise<CachedAudioEntry | null> {
    if (!YOUTUBE_ID_REGEX.test(videoId)) return null;

    const cached = this.getEntry(videoId);
    if (cached) return cached;

    const existingFlight = this.inFlight.get(videoId);
    if (existingFlight) {
      return existingFlight;
    }

    const task = this.fetchAndCacheYouTubeAudio(videoId).finally(() => {
      this.inFlight.delete(videoId);
    });
    this.inFlight.set(videoId, task);
    return task;
  }

  private async fetchAndCacheYouTubeAudio(videoId: string): Promise<CachedAudioEntry | null> {
    for (const client of INNERTUBE_CLIENTS) {
      try {
        const playerRes = await fetch(
          "https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false",
          {
            method: "POST",
            signal: AbortSignal.timeout(INNERTUBE_TIMEOUT_MS),
            headers: {
              "Content-Type": "application/json",
              "User-Agent": client.userAgent,
            },
            body: JSON.stringify({
              context: client.context,
              videoId,
              contentCheckOk: true,
              racyCheckOk: true,
            }),
          }
        );
        if (!playerRes.ok) continue;

        const payload = (await playerRes.json()) as {
          playabilityStatus?: { status?: string };
          videoDetails?: { isLiveContent?: boolean };
          streamingData?: { adaptiveFormats?: AdaptiveAudioFormat[] };
        };

        if (payload.playabilityStatus?.status !== "OK" || payload.videoDetails?.isLiveContent) {
          continue;
        }

        const selected = selectBestAudioFormat(
          payload.streamingData?.adaptiveFormats,
          this.maxSingleEntryBytes
        );
        if (!selected) continue;

        const audioBytes = await this.downloadWithByteCap(selected.url, client.userAgent);
        if (!audioBytes) continue;

        return this.storeEntry(videoId, audioBytes, selected.contentType);
      } catch {
        // Try fallback Innertube client or let normal playback handle it
      }
    }
    return null;
  }

  private async downloadWithByteCap(url: string, userAgent: string): Promise<Uint8Array | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": userAgent,
          Accept: "*/*",
        },
      });
      if (!res.ok || !res.body) return null;

      const headerLen = Number(res.headers.get("content-length") || "0");
      if (Number.isFinite(headerLen) && headerLen > this.maxSingleEntryBytes) {
        controller.abort();
        return null;
      }

      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        total += value.byteLength;
        if (total > this.maxSingleEntryBytes) {
          controller.abort();
          return null;
        }
        chunks.push(value);
      }

      if (total === 0) return null;
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return merged;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
}
