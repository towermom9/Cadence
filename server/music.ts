import { PermissionsBitField, type Client, type GuildMember, type User } from "discord.js";
import {
  EQList,
  LavalinkManager,
  type LavalinkNode,
  type Player,
  type SearchPlatform,
  type Track,
  type UnresolvedTrack,
} from "lavalink-client";
import { cleanArtistTag, splitArtists } from "@shared/artists";
import { interleaveFairQueue } from "@shared/queue";
import { uiVolumeToLavalink } from "@shared/volume";
import type {
  ActivePlayerDiagnosticDTO,
  ArtistProfileDTO,
  ArtistSortMode,
  AudioOutputMode,
  AutoplayClickBehavior,
  AutoplayMood,
  EnqueueMode,
  EqualizerBandDTO,
  FilterPreset,
  ListenerDTO,
  PlayerStateDTO,
  RelatedArtistDTO,
  RepeatModeType,
  SearchSource,
  SleepTimerAction,
  SleepTimerDTO,
  SleepTimerMode,
  ToastLevel,
  TrackChapterDTO,
  TrackDTO,
  VoteActionType,
  VoteSkipStateDTO,
} from "@shared/types";
import { NextTrackAudioCache } from "./audioCache";
import { config } from "./config";
import type { CadenceDatabase } from "./db";

export interface RequesterInfo {
  id: string;
  username: string;
  avatarUrl: string | null;
}

const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
const PRELOAD_AHEAD_COUNT = 2;

export interface PreloadableTrackLike {
  encoded?: string | null;
  resolve?: unknown;
  userData?: unknown;
}

export interface AudioPreloadableTrackLike extends PreloadableTrackLike {
  info?: {
    identifier?: string | null;
    uri?: string | null;
    duration?: number | null;
    isStream?: boolean | null;
  };
}

function getOrderedUpcomingTracks<T>(
  queueTracks: readonly T[],
  previousTracks: readonly T[],
  repeatMode: RepeatModeType,
  limit: number,
  isAutoplay: (track: T) => boolean
): T[] {
  const ordered: T[] = [];
  if (repeatMode === "queue") {
    const manualQueue = queueTracks.filter((t) => !isAutoplay(t));
    for (const t of manualQueue.slice(0, limit)) {
      ordered.push(t);
    }
    if (ordered.length < limit && previousTracks.length > 0) {
      // Queue Loop wraps to the oldest track in `previous` (last element)
      const wrapTrack = previousTracks[previousTracks.length - 1];
      if (wrapTrack && !ordered.includes(wrapTrack)) {
        ordered.push(wrapTrack);
      }
    }
  } else {
    for (const t of queueTracks.slice(0, limit)) {
      ordered.push(t);
    }
  }
  return ordered;
}

/**
 * Selects up to `limit` upcoming unresolved tracks in playback order so Lavalink
 * can pre-resolve their `encoded` payload in the background before the current track ends.
 * When Queue Loop is active and manual upcoming tracks are running out, also checks the
 * wrap-around track at the tail of `previousTracks`.
 */
export function pickTracksToPreload<T extends PreloadableTrackLike>(
  queueTracks: readonly T[],
  previousTracks: readonly T[],
  options?: {
    repeatMode?: RepeatModeType;
    limit?: number;
    isAutoplay?: (track: T) => boolean;
    alreadyAttempted?: WeakSet<object>;
  }
): T[] {
  const limit = Math.max(1, options?.limit ?? PRELOAD_AHEAD_COUNT);
  const repeatMode = options?.repeatMode ?? "off";
  const isAutoplay = options?.isAutoplay ?? (() => false);
  const attempted = options?.alreadyAttempted;

  const isUnresolvedCandidate = (t: T | undefined | null): t is T => {
    if (!t || typeof t !== "object") return false;
    if (typeof t.encoded === "string" && t.encoded.length > 0) return false;
    if (typeof t.resolve !== "function") return false;
    if (attempted?.has(t as object)) return false;
    return true;
  };

  return getOrderedUpcomingTracks(queueTracks, previousTracks, repeatMode, limit, isAutoplay).filter(
    isUnresolvedCandidate
  );
}

/**
 * Selects up to `limit` upcoming resolved YouTube/YTM tracks in playback order
 * eligible for background audio pre-caching.
 */
export function pickTracksForAudioPreload<T extends AudioPreloadableTrackLike>(
  queueTracks: readonly T[],
  previousTracks: readonly T[],
  options?: {
    repeatMode?: RepeatModeType;
    limit?: number;
    maxDurationMs?: number;
    isAutoplay?: (track: T) => boolean;
    alreadyAttempted?: WeakSet<object>;
  }
): T[] {
  const limit = Math.max(1, options?.limit ?? PRELOAD_AHEAD_COUNT);
  const repeatMode = options?.repeatMode ?? "off";
  const maxDurationMs = options?.maxDurationMs ?? config.audioPrecache.maxTrackDurationMs;
  const isAutoplay = options?.isAutoplay ?? (() => false);
  const attempted = options?.alreadyAttempted;

  const isEligible = (t: T | undefined | null): t is T => {
    if (!t || typeof t !== "object") return false;
    if (typeof t.encoded !== "string" || t.encoded.length === 0) return false;
    if (attempted?.has(t as object)) return false;
    const userData = t.userData as Record<string, unknown> | undefined;
    if (typeof userData?.audioCacheKey === "string" && userData.audioCacheKey.length > 0) {
      return false;
    }
    if (t.info?.isStream) return false;
    const duration = typeof t.info?.duration === "number" ? t.info.duration : 0;
    if (duration <= 0 || duration > maxDurationMs) return false;
    return extractYouTubeVideoId(t.info?.identifier, t.info?.uri) !== null;
  };

  return getOrderedUpcomingTracks(queueTracks, previousTracks, repeatMode, limit, isAutoplay).filter(
    isEligible
  );
}

/**
 * Fisher-Yates shuffles only manual queue tracks while leaving Autoplay
 * recommendations untouched at the tail of the queue.
 */
export function shuffleManualQueue<T>(
  tracks: readonly T[],
  isAutoplay: (track: T) => boolean,
  rng: () => number = Math.random
): { manual: T[]; autoplay: T[]; combined: T[] } {
  const manual: T[] = [];
  const autoplay: T[] = [];
  for (const track of tracks) {
    if (isAutoplay(track)) {
      autoplay.push(track);
    } else {
      manual.push(track);
    }
  }
  for (let i = manual.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [manual[i], manual[j]] = [manual[j], manual[i]];
  }
  return { manual, autoplay, combined: [...manual, ...autoplay] };
}

function formatEmptyDelayLabel(seconds: number): string {
  if (seconds <= 0) return "0s";
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0 && secs > 0) return `${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m`;
  return `${secs}s`;
}

/**
 * Detects explicit Official Video / Music Video markers in track titles
 * without false-positiving on regular songs that merely mention the word "video".
 */
export function isOfficialMusicVideoTitle(title: string): boolean {
  const clean = (title || "").trim();
  if (!clean) return false;
  return (
    /[\(\[\|\-\u2013\u2014]\s*(?:official\s+(?:music\s+|4k\s+|hd\s+)?video|music\s+video|official\s+m\/?v|m\/v|mv)\s*[\)\]]?(?:\s*$|\s*[\(\[\|])/i.test(
      clean
    ) ||
    /\bofficial\s+(?:music\s+)?video\b/i.test(clean) ||
    /\bofficial\s+m\/?v\b/i.test(clean)
  );
}

/**
 * Checks whether a track matches any server blacklist term (track ID, channel/artist, title, or URI).
 */
export function matchesTrackBlacklist(
  track: Pick<TrackDTO, "identifier" | "title" | "author" | "uri">,
  terms: string[]
): string | null {
  if (!terms || terms.length === 0) return null;
  const idLower = (track.identifier || "").toLowerCase();
  const titleLower = (track.title || "").toLowerCase();
  const authorLower = (track.author || "").toLowerCase();
  const uriLower = (track.uri || "").toLowerCase();
  for (const raw of terms) {
    const term = raw.trim().toLowerCase();
    if (!term) continue;
    if (
      idLower === term ||
      titleLower.includes(term) ||
      authorLower.includes(term) ||
      uriLower.includes(term)
    ) {
      return raw.trim();
    }
  }
  return null;
}

function isUrl(input: string): boolean {
  return /^https?:\/\/\S+$/i.test(input.trim());
}

export function userToRequester(user: User | GuildMember): RequesterInfo {
  if ("user" in user) {
    return {
      id: user.id,
      username: user.displayName || user.user.globalName || user.user.username,
      avatarUrl: user.user.displayAvatarURL({ size: 64 }),
    };
  }
  return {
    id: user.id,
    username: user.globalName || user.username,
    avatarUrl: user.displayAvatarURL({ size: 64 }),
  };
}

function extractRequester(raw: unknown): RequesterInfo | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.id === "string" && typeof candidate.username === "string") {
    return {
      id: candidate.id,
      username: candidate.username,
      avatarUrl: typeof candidate.avatarUrl === "string" ? candidate.avatarUrl : null,
    };
  }
  return undefined;
}

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const YTIMG_PATH_REGEX = /^\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\/(?:default|mqdefault|hqdefault|sddefault)\.(?:jpg|webp)$/i;

export function parseYouTubeViewCount(raw: string | undefined | null): number {
  if (!raw) return 0;
  const cleaned = raw.toLowerCase().replace(/views?|plays?|watching/g, "").trim();
  if (!cleaned || cleaned.includes("no")) return 0;
  const compact = cleaned.match(/^([\d.,]+)\s*([kmb])$/i);
  if (compact) {
    const num = Number.parseFloat(compact[1].replace(/,/g, ""));
    if (!Number.isFinite(num)) return 0;
    const mult =
      compact[2].toLowerCase() === "b"
        ? 1_000_000_000
        : compact[2].toLowerCase() === "m"
          ? 1_000_000
          : 1_000;
    return Math.round(num * mult);
  }
  const digits = cleaned.replace(/[^0-9]/g, "");
  if (!digits) return 0;
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseYouTubeDurationMs(raw: string | undefined | null): number {
  if (!raw) return 0;
  const parts = raw
    .trim()
    .split(":")
    .map((p) => Number.parseInt(p, 10));
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return 0;
  }
  const seconds =
    parts.length === 3
      ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts[0] * 60 + parts[1];
  return seconds * 1000;
}

export interface ParsedYouTubeVideoItem {
  videoId: string;
  title: string;
  author: string;
  viewCount: number;
  publishedText?: string;
  durationMs: number;
}

function readYtText(field: unknown): string {
  if (!field || typeof field !== "object") return "";
  const obj = field as { simpleText?: unknown; runs?: { text?: unknown }[] };
  if (typeof obj.simpleText === "string") return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs.map((r) => (typeof r?.text === "string" ? r.text : "")).join("");
  }
  return "";
}

export function extractYouTubeVideoRenderers(root: unknown): ParsedYouTubeVideoItem[] {
  const results: ParsedYouTubeVideoItem[] = [];
  const seen = new Set<string>();
  const stack: unknown[] = [root];

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        stack.push(node[i]);
      }
      continue;
    }

    const record = node as Record<string, unknown>;
    if (record.videoRenderer && typeof record.videoRenderer === "object") {
      const vr = record.videoRenderer as Record<string, unknown>;
      const videoId = typeof vr.videoId === "string" ? vr.videoId : "";
      const durationMs = parseYouTubeDurationMs(readYtText(vr.lengthText));
      if (YOUTUBE_ID_REGEX.test(videoId) && !seen.has(videoId) && durationMs > 0) {
        const title = readYtText(vr.title).trim();
        const author = (
          readYtText(vr.ownerText) ||
          readYtText(vr.longBylineText) ||
          readYtText(vr.shortBylineText)
        ).trim();
        const viewCount = parseYouTubeViewCount(
          readYtText(vr.viewCountText) || readYtText(vr.shortViewCountText)
        );
        const publishedText = readYtText(vr.publishedTimeText).trim() || undefined;
        if (title) {
          seen.add(videoId);
          results.push({
            videoId,
            title,
            author: author || "Unknown Artist",
            viewCount,
            publishedText,
            durationMs,
          });
        }
      }
      continue;
    }

    for (const val of Object.values(record)) {
      if (val && typeof val === "object") {
        stack.push(val);
      }
    }
  }

  return results;
}

const YT_BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  Cookie: "CONSENT=YES+cb.20210328-17-p0.en+FX+917; SOCS=CAI",
};

/**
 * Extracts an 11-character YouTube video ID from a track identifier or URI.
 */
export function extractYouTubeVideoId(
  trackId?: string | null,
  trackUri?: string | null
): string | null {
  const id = (trackId || "").trim();
  if (YOUTUBE_ID_REGEX.test(id)) return id;

  const uri = (trackUri || "").trim();
  if (!uri) return null;
  const patterns = [
    /[?&]v=([A-Za-z0-9_-]{11})(?:[&#]|$)/i,
    /youtu\.be\/([A-Za-z0-9_-]{11})(?:[?&#/]|$)/i,
    /youtube\.com\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})(?:[?&#/]|$)/i,
  ];
  for (const re of patterns) {
    const m = uri.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

/**
 * Normalizes and validates a YouTube channel URL to prevent SSRF and strip sub-tab suffixes.
 */
export function normalizeYouTubeChannelUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== "www.youtube.com" && host !== "youtube.com" && host !== "m.youtube.com") {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    const handleMatch = cleanPath.match(/^\/(@[^/]+)/);
    if (handleMatch) return `https://www.youtube.com/${handleMatch[1]}`;
    const channelMatch = cleanPath.match(/^\/(channel\/UC[A-Za-z0-9_-]+)/);
    if (channelMatch) return `https://www.youtube.com/${channelMatch[1]}`;
    const legacyMatch = cleanPath.match(/^\/((?:c|user)\/[^/]+)/);
    if (legacyMatch) return `https://www.youtube.com/${legacyMatch[1]}`;
    return null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a seed track's owning YouTube channel corresponds to the artist the user clicked,
 * preventing false attribution on multi-artist collaborations while preserving single-author channels
 * even when display names include symbols or suffixes.
 */
export function shouldUseTrackChannelForArtist(opts: {
  requestedArtist: string;
  trackAuthor?: string | null;
  channelAuthorName?: string | null;
  channelUrl?: string | null;
}): boolean {
  const cleanRequested = cleanArtistTag(opts.requestedArtist).toLowerCase().trim();
  if (!cleanRequested) return false;

  const cleanChannel = cleanArtistTag(opts.channelAuthorName || "").toLowerCase().trim();
  if (cleanChannel) {
    if (cleanChannel === cleanRequested) return true;
    const channelParts = splitArtists(opts.channelAuthorName || "").map((p) =>
      cleanArtistTag(p).toLowerCase().trim()
    );
    if (channelParts.includes(cleanRequested)) return true;
  }

  const normalizedUrl = normalizeYouTubeChannelUrl(opts.channelUrl);
  const handleMatch = normalizedUrl?.match(/\/@([^/]+)$/);
  if (handleMatch?.[1]) {
    const compactHandle = handleMatch[1].toLowerCase().replace(/[^a-z0-9]/g, "");
    const compactReq = cleanRequested.replace(/[^a-z0-9]/g, "");
    if (compactReq && compactHandle === compactReq) return true;
  }

  // If the song has a single author credit and the user clicked that exact author,
  // the owning YouTube channel IS the creator linked to the song.
  if (opts.trackAuthor) {
    const parts = splitArtists(opts.trackAuthor);
    if (parts.length <= 1) {
      const cleanTrackAuthor = cleanArtistTag(opts.trackAuthor).toLowerCase().trim();
      if (cleanTrackAuthor === cleanRequested) return true;
    }
  }

  return false;
}

function parseYtInitialData(html: string): unknown | null {
  const match =
    html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) ||
    html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});/);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]) as unknown;
  } catch {
    return null;
  }
}

/**
 * Extracts video entries from YouTube channel pages & Innertube browse continuations,
 * supporting both modern lockupViewModel grids and classic videoRenderer / gridVideoRenderer layouts.
 */
export function extractYouTubeChannelVideos(
  root: unknown,
  fallbackAuthor: string
): ParsedYouTubeVideoItem[] {
  const results: ParsedYouTubeVideoItem[] = [];
  const seen = new Set<string>();
  const stack: unknown[] = [root];

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        stack.push(node[i]);
      }
      continue;
    }

    const record = node as Record<string, unknown>;

    // Modern YouTube channel grid item (lockupViewModel)
    if (record.lockupViewModel && typeof record.lockupViewModel === "object") {
      const lvm = record.lockupViewModel as Record<string, unknown>;
      const videoId = typeof lvm.contentId === "string" ? lvm.contentId : "";
      if (YOUTUBE_ID_REGEX.test(videoId) && !seen.has(videoId)) {
        const metaVm = (lvm.metadata as Record<string, unknown> | undefined)
          ?.lockupMetadataViewModel as Record<string, unknown> | undefined;
        const titleObj = metaVm?.title as { content?: unknown } | undefined;
        const title = typeof titleObj?.content === "string" ? titleObj.content.trim() : "";

        // Duration from thumbnail badge overlay
        let durationMs = 0;
        const thumbVm = (lvm.contentImage as Record<string, unknown> | undefined)
          ?.thumbnailViewModel as { overlays?: unknown[] } | undefined;
        if (Array.isArray(thumbVm?.overlays)) {
          for (const ov of thumbVm.overlays) {
            const badges = (ov as Record<string, unknown>)?.thumbnailBottomOverlayViewModel as
              | { badges?: unknown[] }
              | undefined;
            if (!Array.isArray(badges?.badges)) continue;
            for (const b of badges.badges) {
              const badgeVm = (b as Record<string, unknown>)?.thumbnailBadgeViewModel as
                | { text?: unknown }
                | undefined;
              if (typeof badgeVm?.text === "string") {
                const parsed = parseYouTubeDurationMs(badgeVm.text);
                if (parsed > 0) {
                  durationMs = parsed;
                  break;
                }
              }
            }
            if (durationMs > 0) break;
          }
        }

        // Views & published date from contentMetadataViewModel rows
        let viewCount = 0;
        let publishedText: string | undefined;
        const contentMeta = (metaVm?.metadata as Record<string, unknown> | undefined)
          ?.contentMetadataViewModel as { metadataRows?: unknown[] } | undefined;
        if (Array.isArray(contentMeta?.metadataRows)) {
          for (const row of contentMeta.metadataRows) {
            const parts = (row as { metadataParts?: unknown[] } | undefined)?.metadataParts;
            if (!Array.isArray(parts)) continue;
            for (const part of parts) {
              const p = part as {
                text?: { content?: unknown };
                accessibilityLabel?: unknown;
                leadingIcon?: { name?: unknown };
              };
              const text = typeof p.text?.content === "string" ? p.text.content.trim() : "";
              const a11y = typeof p.accessibilityLabel === "string" ? p.accessibilityLabel.trim() : "";
              if (!text && !a11y) continue;
              if (
                !viewCount &&
                (/\bviews?\b/i.test(text) ||
                  /\bviews?\b/i.test(a11y) ||
                  p.leadingIcon?.name === "PLAY_ARROW_OUTLINED")
              ) {
                viewCount = parseYouTubeViewCount(text || a11y);
              } else if (
                !publishedText &&
                (/\bago\b|streamed|premiered/i.test(text) || /\bago\b/i.test(a11y))
              ) {
                publishedText = text || a11y;
              }
            }
          }
        }

        if (title && durationMs > 0) {
          seen.add(videoId);
          results.push({
            videoId,
            title,
            author: fallbackAuthor,
            viewCount,
            publishedText,
            durationMs,
          });
        }
      }
      continue;
    }

    // Classic videoRenderer / gridVideoRenderer / playlistVideoRenderer
    const classic =
      (record.videoRenderer as Record<string, unknown> | undefined) ??
      (record.gridVideoRenderer as Record<string, unknown> | undefined) ??
      (record.playlistVideoRenderer as Record<string, unknown> | undefined);
    if (classic && typeof classic === "object") {
      const videoId = typeof classic.videoId === "string" ? classic.videoId : "";
      const durationMs = parseYouTubeDurationMs(readYtText(classic.lengthText));
      if (YOUTUBE_ID_REGEX.test(videoId) && !seen.has(videoId) && durationMs > 0) {
        const title = readYtText(classic.title).trim();
        const author =
          (
            readYtText(classic.ownerText) ||
            readYtText(classic.longBylineText) ||
            readYtText(classic.shortBylineText)
          ).trim() || fallbackAuthor;
        const viewCount = parseYouTubeViewCount(
          readYtText(classic.viewCountText) || readYtText(classic.shortViewCountText)
        );
        const publishedText = readYtText(classic.publishedTimeText).trim() || undefined;
        if (title) {
          seen.add(videoId);
          results.push({
            videoId,
            title,
            author,
            viewCount,
            publishedText,
            durationMs,
          });
        }
      }
      continue;
    }

    for (const val of Object.values(record)) {
      if (val && typeof val === "object") {
        stack.push(val);
      }
    }
  }

  return results;
}

/**
 * Finds the "Popular" sort chip continuation token on a YouTube channel Videos tab.
 */
export function extractChannelPopularContinuationToken(ytInitialData: unknown): string | null {
  if (!ytInitialData || typeof ytInitialData !== "object") return null;
  const data = ytInitialData as {
    contents?: {
      twoColumnBrowseResultsRenderer?: {
        tabs?: {
          tabRenderer?: {
            selected?: boolean;
            content?: {
              richGridRenderer?: {
                header?: {
                  chipBarViewModel?: {
                    chips?: {
                      chipViewModel?: {
                        text?: string;
                        tapCommand?: {
                          innertubeCommand?: {
                            continuationCommand?: { token?: string };
                          };
                        };
                      };
                    }[];
                  };
                  feedFilterChipBarRenderer?: {
                    contents?: {
                      chipCloudChipRenderer?: {
                        text?: unknown;
                        navigationEndpoint?: {
                          continuationCommand?: { token?: string };
                        };
                      };
                    }[];
                  };
                };
              };
            };
          };
        }[];
      };
    };
  };

  const tabs = data.contents?.twoColumnBrowseResultsRenderer?.tabs ?? [];
  const selectedTab = tabs.find((t) => t.tabRenderer?.selected);
  const header = selectedTab?.tabRenderer?.content?.richGridRenderer?.header;
  if (!header) return null;

  const modernChips = header.chipBarViewModel?.chips ?? [];
  for (const chip of modernChips) {
    const text = chip.chipViewModel?.text ?? "";
    if (/^popular$/i.test(text.trim())) {
      const token = chip.chipViewModel?.tapCommand?.innertubeCommand?.continuationCommand?.token;
      if (typeof token === "string" && token.length > 0) return token;
    }
  }

  const legacyChips = header.feedFilterChipBarRenderer?.contents ?? [];
  for (const chip of legacyChips) {
    const text = readYtText(chip.chipCloudChipRenderer?.text);
    if (/^popular$/i.test(text.trim())) {
      const token = chip.chipCloudChipRenderer?.navigationEndpoint?.continuationCommand?.token;
      if (typeof token === "string" && token.length > 0) return token;
    }
  }

  return null;
}

async function resolveYouTubeVideoChannel(
  videoId: string
): Promise<{ authorName: string; channelUrl: string } | null> {
  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${videoId}`
      )}&format=json`,
      {
        signal: AbortSignal.timeout(4000),
        headers: {
          "User-Agent": YT_BROWSER_HEADERS["User-Agent"],
          "Accept-Language": "en-US,en;q=0.9",
        },
      }
    );
    if (oembedRes.ok) {
      const body = (await oembedRes.json()) as {
        author_name?: string;
        author_url?: string;
      };
      const normalized = normalizeYouTubeChannelUrl(body.author_url);
      if (normalized) {
        return {
          authorName: (body.author_name || "").trim(),
          channelUrl: normalized,
        };
      }
    }
  } catch {
    // Fall through to watch-page lookup
  }

  try {
    const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=en&gl=US`, {
      signal: AbortSignal.timeout(4500),
      headers: YT_BROWSER_HEADERS,
    });
    if (!watchRes.ok) return null;
    const html = await watchRes.text();
    const channelIdMatch = html.match(/"channelId":"(UC[A-Za-z0-9_-]{20,})"/);
    if (!channelIdMatch?.[1]) return null;
    const ownerMatch = html.match(/"ownerChannelName":"([^"]+)"/);
    return {
      authorName: ownerMatch?.[1] ?? "",
      channelUrl: `https://www.youtube.com/channel/${channelIdMatch[1]}`,
    };
  } catch {
    return null;
  }
}

async function fetchYouTubeChannelProfile(
  rawChannelUrl: string,
  fallbackName: string,
  sort: ArtistSortMode,
  source: SearchSource,
  requester?: RequesterInfo
): Promise<ArtistProfileDTO | null> {
  const baseUrl = normalizeYouTubeChannelUrl(rawChannelUrl);
  if (!baseUrl) return null;

  try {
    const videosRes = await fetch(`${baseUrl}/videos?hl=en&gl=US`, {
      signal: AbortSignal.timeout(5000),
      headers: YT_BROWSER_HEADERS,
    });
    if (!videosRes.ok) return null;
    const videosHtml = await videosRes.text();
    const initialData = parseYtInitialData(videosHtml) as {
      metadata?: {
        channelMetadataRenderer?: {
          title?: string;
          vanityChannelUrl?: string;
          channelUrl?: string;
          avatar?: { thumbnails?: { url?: string }[] };
        };
      };
    } | null;
    if (!initialData) return null;

    const meta = initialData.metadata?.channelMetadataRenderer;
    const channelName = (meta?.title || fallbackName).trim() || fallbackName;
    const canonicalUrl =
      normalizeYouTubeChannelUrl(meta?.vanityChannelUrl) ??
      normalizeYouTubeChannelUrl(meta?.channelUrl) ??
      baseUrl;
    const handleMatch = canonicalUrl.match(/\/(@[^/]+)$/);
    const channelHandle = handleMatch?.[1] ?? null;
    const rawAvatar = meta?.avatar?.thumbnails?.slice(-1)?.[0]?.url ?? null;
    const avatarUrl = rawAvatar
      ? rawAvatar.startsWith("//")
        ? `https:${rawAvatar}`
        : rawAvatar.replace(/^http:\/\//i, "https://")
      : null;

    let items: ParsedYouTubeVideoItem[] = [];

    if (sort === "popular") {
      const popularToken = extractChannelPopularContinuationToken(initialData);
      if (popularToken) {
        try {
          const browseRes = await fetch("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false", {
            method: "POST",
            signal: AbortSignal.timeout(5000),
            headers: {
              ...YT_BROWSER_HEADERS,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              context: {
                client: {
                  clientName: "WEB",
                  clientVersion: "2.20250101.00.00",
                  hl: "en",
                  gl: "US",
                },
              },
              continuation: popularToken,
            }),
          });
          if (browseRes.ok) {
            const browseJson = (await browseRes.json()) as unknown;
            items = extractYouTubeChannelVideos(browseJson, channelName);
          }
        } catch {
          // Fall back to initial tab videos below
        }
      }
    }

    if (items.length === 0) {
      items = extractYouTubeChannelVideos(initialData, channelName);
    }

    // Auto-generated "- Topic" channels often have tracks on /featured rather than /videos
    if (items.length === 0) {
      try {
        const featuredRes = await fetch(`${baseUrl}/featured?hl=en&gl=US`, {
          signal: AbortSignal.timeout(5000),
          headers: YT_BROWSER_HEADERS,
        });
        if (featuredRes.ok) {
          const featuredData = parseYtInitialData(await featuredRes.text());
          if (featuredData) {
            items = extractYouTubeChannelVideos(featuredData, channelName);
          }
        }
      } catch {
        // Ignore featured fallback error
      }
    }

    if (items.length === 0) return null;

    const musicLengthItems = items.filter(
      (v) => v.durationMs >= 20_000 && v.durationMs <= 3 * 60 * 60_000
    );
    const chosen = musicLengthItems.length > 0 ? musicLengthItems : items;

    const topSongs: TrackDTO[] = chosen.slice(0, 60).map((item) => ({
      encoded: "",
      identifier: item.videoId,
      title: item.title,
      author: item.author || channelName,
      duration: item.durationMs,
      uri: `https://www.youtube.com/watch?v=${item.videoId}`,
      artworkUrl: `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
      sourceName: source === "ytmsearch" ? "youtubemusic" : "youtube",
      isStream: false,
      viewCount: item.viewCount > 0 ? item.viewCount : undefined,
      publishedText: item.publishedText,
      requester,
    }));

    if (sort === "popular" && topSongs.some((t) => (t.viewCount ?? 0) > 0)) {
      topSongs.sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0));
    }

    return {
      name: cleanArtistTag(channelName) || channelName,
      artworkUrl: avatarUrl || topSongs[0]?.artworkUrl || null,
      browseId:
        typeof (meta as { externalId?: unknown } | undefined)?.externalId === "string"
          ? ((meta as { externalId?: string }).externalId ?? null)
          : null,
      channelUrl: canonicalUrl,
      channelHandle,
      trackCount: topSongs.length,
      topSongs,
      relatedTracks: [],
      sort,
      source,
    };
  } catch {
    return null;
  }
}

const YTM_HEADERS = {
  "User-Agent": YT_BROWSER_HEADERS["User-Agent"],
  "Accept-Language": "en-US,en;q=0.9",
  "Content-Type": "application/json",
  Origin: "https://music.youtube.com",
  Referer: "https://music.youtube.com/",
};

const YTM_CONTEXT = {
  client: {
    clientName: "WEB_REMIX",
    clientVersion: "1.20250101.01.00",
    hl: "en",
    gl: "US",
  },
};

export interface YtmArtistRef {
  name: string;
  browseId: string;
}

/**
 * Extracts clickable artist/channel browseIds linked directly to a track from YouTube Music's /next payload.
 */
export function extractYtmNextArtists(nextJson: unknown): YtmArtistRef[] {
  const refs: YtmArtistRef[] = [];
  const seen = new Set<string>();
  const root = nextJson as {
    contents?: {
      singleColumnMusicWatchNextResultsRenderer?: {
        tabbedRenderer?: {
          watchNextTabbedResultsRenderer?: {
            tabs?: {
              tabRenderer?: {
                content?: {
                  musicQueueRenderer?: {
                    content?: {
                      playlistPanelRenderer?: {
                        contents?: {
                          playlistPanelVideoRenderer?: {
                            longBylineText?: { runs?: unknown[] };
                            shortBylineText?: { runs?: unknown[] };
                          };
                        }[];
                      };
                    };
                  };
                };
              };
            }[];
          };
        };
      };
    };
  };

  const firstItem =
    root?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
      ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer?.content
      ?.playlistPanelRenderer?.contents?.[0]?.playlistPanelVideoRenderer;
  const runs = [
    ...(firstItem?.longBylineText?.runs ?? []),
    ...(firstItem?.shortBylineText?.runs ?? []),
  ];

  for (const rawRun of runs) {
    const run = rawRun as {
      text?: string;
      navigationEndpoint?: {
        browseEndpoint?: {
          browseId?: string;
        };
      };
    };
    const browseId = run?.navigationEndpoint?.browseEndpoint?.browseId ?? "";
    const name = (run?.text ?? "").trim();
    if (name && /^UC[A-Za-z0-9_-]{18,32}$/.test(browseId) && !seen.has(browseId)) {
      seen.add(browseId);
      refs.push({ name, browseId });
    }
  }
  return refs;
}

async function resolveYouTubeMusicTrackArtists(videoId: string): Promise<YtmArtistRef[]> {
  try {
    const res = await fetch("https://music.youtube.com/youtubei/v1/next?prettyPrint=false", {
      method: "POST",
      signal: AbortSignal.timeout(4500),
      headers: YTM_HEADERS,
      body: JSON.stringify({ context: YTM_CONTEXT, videoId }),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as unknown;
    return extractYtmNextArtists(json);
  } catch {
    return [];
  }
}

/**
 * Searches YouTube Music's Artists-only entity index (not video search) to resolve an artist's canonical browseId.
 */
async function searchYouTubeMusicArtist(artistName: string): Promise<YtmArtistRef | null> {
  try {
    const res = await fetch("https://music.youtube.com/youtubei/v1/search?prettyPrint=false", {
      method: "POST",
      signal: AbortSignal.timeout(4500),
      headers: YTM_HEADERS,
      body: JSON.stringify({
        context: YTM_CONTEXT,
        query: artistName,
        // YouTube Music "Artists" filter protobuf
        params: "EgWKAQIgAWoKEAkQChADEAUQBA%3D%3D",
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      contents?: {
        tabbedSearchResultsRenderer?: {
          tabs?: {
            tabRenderer?: {
              content?: {
                sectionListRenderer?: {
                  contents?: {
                    musicShelfRenderer?: {
                      contents?: {
                        musicResponsiveListItemRenderer?: {
                          navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
                          flexColumns?: {
                            musicResponsiveListItemFlexColumnRenderer?: {
                              text?: { runs?: { text?: string }[] };
                            };
                          }[];
                        };
                      }[];
                    };
                  }[];
                };
              };
            };
          }[];
        };
      };
    };

    const shelves =
      json?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents ?? [];
    const candidates: YtmArtistRef[] = [];
    for (const shelf of shelves) {
      for (const item of shelf.musicShelfRenderer?.contents ?? []) {
        const mrl = item.musicResponsiveListItemRenderer;
        const browseId = mrl?.navigationEndpoint?.browseEndpoint?.browseId ?? "";
        const name = (
          mrl?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
            ?.map((r) => r.text ?? "")
            .join("") ?? ""
        ).trim();
        if (name && /^UC[A-Za-z0-9_-]{18,32}$/.test(browseId)) {
          candidates.push({ name, browseId });
        }
      }
    }
    if (candidates.length === 0) return null;
    const needle = cleanArtistTag(artistName).toLowerCase().trim();
    const exact = candidates.find(
      (c) => cleanArtistTag(c.name).toLowerCase().trim() === needle
    );
    return exact ?? candidates[0];
  } catch {
    return null;
  }
}

/**
 * Searches YouTube's Channels-only index (sp=EgIQAg%3D%3D) to resolve an actual channel page URL.
 */
async function searchYouTubeChannel(artistName: string): Promise<string | null> {
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      artistName
    )}&sp=EgIQAg%3D%3D&hl=en&gl=US`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4500),
      headers: YT_BROWSER_HEADERS,
    });
    if (!res.ok) return null;
    const data = parseYtInitialData(await res.text());
    if (!data) return null;

    const candidates: { title: string; url: string }[] = [];
    const stack: unknown[] = [data];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
        continue;
      }
      const rec = node as Record<string, unknown>;
      if (rec.channelRenderer && typeof rec.channelRenderer === "object") {
        const cr = rec.channelRenderer as {
          channelId?: string;
          title?: unknown;
          navigationEndpoint?: { browseEndpoint?: { canonicalBaseUrl?: string } };
        };
        const title = readYtText(cr.title).trim();
        const canonical = cr.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl;
        const resolved =
          normalizeYouTubeChannelUrl(canonical ? `https://www.youtube.com${canonical}` : null) ??
          (cr.channelId && /^UC[A-Za-z0-9_-]{18,32}$/.test(cr.channelId)
            ? `https://www.youtube.com/channel/${cr.channelId}`
            : null);
        if (title && resolved) {
          candidates.push({ title, url: resolved });
        }
        continue;
      }
      for (const val of Object.values(rec)) {
        if (val && typeof val === "object") stack.push(val);
      }
    }

    if (candidates.length === 0) return null;
    const needle = cleanArtistTag(artistName).toLowerCase().trim();
    const exact = candidates.find(
      (c) => cleanArtistTag(c.title).toLowerCase().trim() === needle
    );
    return (exact ?? candidates[0]).url;
  } catch {
    return null;
  }
}

function parseYtmResponsiveTrackItem(
  mrl: Record<string, unknown>,
  fallbackAuthor: string,
  requester?: RequesterInfo
): TrackDTO | null {
  const playlistItemData = mrl.playlistItemData as { videoId?: string } | undefined;
  const overlayVid = (
    (mrl.overlay as Record<string, unknown> | undefined)?.musicItemThumbnailOverlayRenderer as
      | Record<string, unknown>
      | undefined
  )?.content as
    | {
        musicPlayButtonRenderer?: {
          playNavigationEndpoint?: { watchEndpoint?: { videoId?: string } };
        };
      }
    | undefined;
  const videoId =
    playlistItemData?.videoId ||
    overlayVid?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
    "";
  if (!YOUTUBE_ID_REGEX.test(videoId)) return null;

  const flexCols = Array.isArray(mrl.flexColumns) ? mrl.flexColumns : [];
  const colTexts = flexCols.map((fc) => {
    const renderer = (fc as { musicResponsiveListItemFlexColumnRenderer?: { text?: unknown } })
      ?.musicResponsiveListItemFlexColumnRenderer;
    return readYtText(renderer?.text).trim();
  });

  const title = colTexts[0] || "";
  if (!title) return null;

  let author = fallbackAuthor;
  let viewCount = 0;
  for (let i = 1; i < colTexts.length; i++) {
    const col = colTexts[i];
    if (!col) continue;
    const segments = col
      .split(/\s*[•·]\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const seg of segments) {
      if (/\b(?:plays?|views?)\b/i.test(seg)) {
        const parsed = parseYouTubeViewCount(seg);
        if (parsed > 0 && !viewCount) viewCount = parsed;
      } else if (i === 1 && !/^\d+:\d{2}/.test(seg) && author === fallbackAuthor) {
        author = seg;
      }
    }
  }

  let durationMs = 0;
  const fixedCols = Array.isArray(mrl.fixedColumns) ? mrl.fixedColumns : [];
  for (const fc of fixedCols) {
    const renderer = (fc as { musicResponsiveListItemFixedColumnRenderer?: { text?: unknown } })
      ?.musicResponsiveListItemFixedColumnRenderer;
    const parsed = parseYouTubeDurationMs(readYtText(renderer?.text));
    if (parsed > 0) {
      durationMs = parsed;
      break;
    }
  }

  const thumbs = (
    (mrl.thumbnail as Record<string, unknown> | undefined)?.musicThumbnailRenderer as
      | { thumbnail?: { thumbnails?: { url?: string }[] } }
      | undefined
  )?.thumbnail?.thumbnails;
  const rawThumb = thumbs?.[thumbs.length - 1]?.url ?? null;
  const artworkUrl =
    normalizeArtworkUrl(rawThumb, "youtubemusic", videoId) ??
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  return {
    encoded: "",
    identifier: videoId,
    title,
    author,
    duration: durationMs,
    uri: `https://music.youtube.com/watch?v=${videoId}`,
    artworkUrl,
    sourceName: "youtubemusic",
    isStream: false,
    viewCount: viewCount > 0 ? viewCount : undefined,
    requester,
  };
}

export interface YtmReleaseRef {
  title: string;
  playlistId: string;
  year: number;
  subtitle?: string;
}

export interface ParsedYtmArtistPage {
  name: string;
  artworkUrl: string | null;
  subtitle: string | null;
  topSongsPlaylistBrowseId: string | null;
  videosPlaylistBrowseId: string | null;
  inlineSongs: TrackDTO[];
  inlineVideos: TrackDTO[];
  releases: YtmReleaseRef[];
  relatedArtists: RelatedArtistDTO[];
}

/**
 * Parses a YouTube Music Artist /browse JSON response into structured header, songs, videos, and related artists.
 */
export function extractYtmArtistPageData(
  browseJson: unknown,
  fallbackName: string,
  requester?: RequesterInfo
): ParsedYtmArtistPage | null {
  if (!browseJson || typeof browseJson !== "object") return null;
  const root = browseJson as {
    header?: {
      musicImmersiveHeaderRenderer?: Record<string, unknown>;
      musicVisualHeaderRenderer?: Record<string, unknown>;
      musicHeaderRenderer?: Record<string, unknown>;
    };
    contents?: {
      singleColumnBrowseResultsRenderer?: {
        tabs?: {
          tabRenderer?: {
            content?: {
              sectionListRenderer?: {
                contents?: Record<string, unknown>[];
              };
            };
          };
        }[];
      };
    };
  };

  const hdr =
    root.header?.musicImmersiveHeaderRenderer ??
    root.header?.musicVisualHeaderRenderer ??
    root.header?.musicHeaderRenderer;
  if (!hdr) return null;

  const name = readYtText(hdr.title).trim() || fallbackName;
  const monthly = readYtText(hdr.monthlyListenerCount).trim();
  const subs = readYtText(
    (hdr.subscriptionButton as { subscribeButtonRenderer?: { subscriberCountText?: unknown } } | undefined)
      ?.subscribeButtonRenderer?.subscriberCountText
  ).trim();
  const subtitle = monthly || (subs ? `${subs} subscribers` : null);

  const rawThumb =
    (
      (hdr.foregroundThumbnail as Record<string, unknown> | undefined)?.musicThumbnailRenderer as
        | { thumbnail?: { thumbnails?: { url?: string }[] } }
        | undefined
    )?.thumbnail?.thumbnails?.slice(-1)?.[0]?.url ??
    (
      (hdr.thumbnail as Record<string, unknown> | undefined)?.musicThumbnailRenderer as
        | { thumbnail?: { thumbnails?: { url?: string }[] } }
        | undefined
    )?.thumbnail?.thumbnails?.slice(-1)?.[0]?.url ??
    null;
  const artworkUrl = rawThumb
    ? rawThumb.startsWith("//")
      ? `https:${rawThumb}`
      : rawThumb.replace(/^http:\/\//i, "https://")
    : null;

  const shelves =
    root.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents ?? [];

  let topSongsPlaylistBrowseId: string | null = null;
  let videosPlaylistBrowseId: string | null = null;
  const inlineSongs: TrackDTO[] = [];
  const inlineVideos: TrackDTO[] = [];
  const releases: YtmReleaseRef[] = [];
  const seenReleaseIds = new Set<string>();
  const relatedArtists: RelatedArtistDTO[] = [];

  for (const shelf of shelves) {
    if (shelf.musicShelfRenderer && typeof shelf.musicShelfRenderer === "object") {
      const ms = shelf.musicShelfRenderer as {
        title?: unknown;
        bottomEndpoint?: { browseEndpoint?: { browseId?: string } };
        contents?: { musicResponsiveListItemRenderer?: Record<string, unknown> }[];
      };
      const shelfTitle = readYtText(ms.title).trim();
      if (/songs?/i.test(shelfTitle) || inlineSongs.length === 0) {
        if (ms.bottomEndpoint?.browseEndpoint?.browseId && !topSongsPlaylistBrowseId) {
          topSongsPlaylistBrowseId = ms.bottomEndpoint.browseEndpoint.browseId;
        }
        for (const item of ms.contents ?? []) {
          if (!item.musicResponsiveListItemRenderer) continue;
          const dto = parseYtmResponsiveTrackItem(
            item.musicResponsiveListItemRenderer,
            name,
            requester
          );
          if (dto) inlineSongs.push(dto);
        }
      }
      continue;
    }

    if (shelf.musicCarouselShelfRenderer && typeof shelf.musicCarouselShelfRenderer === "object") {
      const mcs = shelf.musicCarouselShelfRenderer as {
        header?: {
          musicCarouselShelfBasicHeaderRenderer?: {
            title?: unknown;
            moreContentButton?: {
              buttonRenderer?: {
                navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
              };
            };
          };
        };
        contents?: { musicTwoRowItemRenderer?: Record<string, unknown> }[];
      };
      const headerRenderer = mcs.header?.musicCarouselShelfBasicHeaderRenderer;
      const shelfTitle = readYtText(headerRenderer?.title).trim();
      const moreBrowseId =
        headerRenderer?.moreContentButton?.buttonRenderer?.navigationEndpoint?.browseEndpoint
          ?.browseId ?? null;

      if (/^videos$/i.test(shelfTitle)) {
        if (moreBrowseId) videosPlaylistBrowseId = moreBrowseId;
        for (const item of mcs.contents ?? []) {
          const mtr = item.musicTwoRowItemRenderer as
            | {
                title?: unknown;
                subtitle?: unknown;
                navigationEndpoint?: { watchEndpoint?: { videoId?: string } };
                thumbnailRenderer?: {
                  musicThumbnailRenderer?: { thumbnail?: { thumbnails?: { url?: string }[] } };
                };
              }
            | undefined;
          const videoId = mtr?.navigationEndpoint?.watchEndpoint?.videoId ?? "";
          const title = readYtText(mtr?.title).trim();
          if (!YOUTUBE_ID_REGEX.test(videoId) || !title) continue;
          const subText = readYtText(mtr?.subtitle).trim();
          const viewMatch = subText.match(/([\d.,]+\s*[KMB]?\s*views?)/i);
          const viewCount = parseYouTubeViewCount(viewMatch?.[1]);
          inlineVideos.push({
            encoded: "",
            identifier: videoId,
            title,
            author: name,
            duration: 0,
            uri: `https://www.youtube.com/watch?v=${videoId}`,
            artworkUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            sourceName: "youtube",
            isStream: false,
            viewCount: viewCount > 0 ? viewCount : undefined,
            requester,
          });
        }
      } else if (/singles|albums?|eps?/i.test(shelfTitle)) {
        for (const item of mcs.contents ?? []) {
          const mtr = item.musicTwoRowItemRenderer as
            | {
                title?: unknown;
                subtitle?: unknown;
                thumbnailOverlay?: {
                  musicItemThumbnailOverlayRenderer?: {
                    content?: {
                      musicPlayButtonRenderer?: {
                        playNavigationEndpoint?: {
                          watchPlaylistEndpoint?: { playlistId?: string };
                        };
                      };
                    };
                  };
                };
              }
            | undefined;
          const relTitle = readYtText(mtr?.title).trim();
          const subText = readYtText(mtr?.subtitle).trim();
          const playlistId =
            mtr?.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content
              ?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchPlaylistEndpoint
              ?.playlistId ?? "";
          if (!relTitle || !playlistId || seenReleaseIds.has(playlistId)) continue;
          seenReleaseIds.add(playlistId);
          const yearMatch = subText.match(/\b(19\d{2}|20\d{2})\b/);
          const year = yearMatch ? Number.parseInt(yearMatch[1], 10) : 0;
          releases.push({
            title: relTitle,
            playlistId,
            year,
            subtitle: subText || undefined,
          });
        }
      } else if (/fans might also like|similar artists|related/i.test(shelfTitle)) {
        for (const item of mcs.contents ?? []) {
          const mtr = item.musicTwoRowItemRenderer as
            | {
                title?: unknown;
                subtitle?: unknown;
                navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
                thumbnailRenderer?: {
                  musicThumbnailRenderer?: { thumbnail?: { thumbnails?: { url?: string }[] } };
                };
              }
            | undefined;
          const browseId = mtr?.navigationEndpoint?.browseEndpoint?.browseId ?? "";
          const relName = readYtText(mtr?.title).trim();
          if (!relName || !/^UC[A-Za-z0-9_-]{18,32}$/.test(browseId)) continue;
          const thumb =
            mtr?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)?.[0]
              ?.url ?? null;
          relatedArtists.push({
            name: relName,
            browseId,
            artworkUrl: thumb ? thumb.replace(/^http:\/\//i, "https://") : null,
            subtitle: readYtText(mtr?.subtitle).trim() || undefined,
          });
        }
      }
    }
  }

  return {
    name,
    artworkUrl,
    subtitle,
    topSongsPlaylistBrowseId,
    videosPlaylistBrowseId,
    inlineSongs,
    inlineVideos,
    releases,
    relatedArtists: relatedArtists.slice(0, 12),
  };
}

/**
 * Extracts all tracks from a YouTube Music playlist /browse response (e.g. an artist's Top Songs VLOLAK playlist).
 */
export function extractYtmPlaylistTracks(
  playlistJson: unknown,
  fallbackAuthor: string,
  requester?: RequesterInfo
): TrackDTO[] {
  if (!playlistJson || typeof playlistJson !== "object") return [];
  const root = playlistJson as {
    contents?: {
      twoColumnBrowseResultsRenderer?: {
        secondaryContents?: {
          sectionListRenderer?: {
            contents?: {
              musicPlaylistShelfRenderer?: {
                contents?: { musicResponsiveListItemRenderer?: Record<string, unknown> }[];
              };
            }[];
          };
        };
      };
      singleColumnBrowseResultsRenderer?: {
        tabs?: {
          tabRenderer?: {
            content?: {
              sectionListRenderer?: {
                contents?: {
                  musicPlaylistShelfRenderer?: {
                    contents?: { musicResponsiveListItemRenderer?: Record<string, unknown> }[];
                  };
                }[];
              };
            };
          };
        }[];
      };
    };
  };

  const shelves = [
    ...(root.contents?.twoColumnBrowseResultsRenderer?.secondaryContents?.sectionListRenderer
      ?.contents ?? []),
    ...(root.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents ?? []),
  ];

  const tracks: TrackDTO[] = [];
  const seen = new Set<string>();
  for (const shelf of shelves) {
    for (const item of shelf.musicPlaylistShelfRenderer?.contents ?? []) {
      if (!item.musicResponsiveListItemRenderer) continue;
      const dto = parseYtmResponsiveTrackItem(
        item.musicResponsiveListItemRenderer,
        fallbackAuthor,
        requester
      );
      if (dto && !seen.has(dto.identifier)) {
        seen.add(dto.identifier);
        tracks.push(dto);
      }
    }
  }
  return tracks;
}

async function fetchYtmPlaylistBrowse(
  playlistBrowseId: string,
  fallbackAuthor: string,
  requester?: RequesterInfo
): Promise<TrackDTO[]> {
  try {
    const res = await fetch("https://music.youtube.com/youtubei/v1/browse?prettyPrint=false", {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: YTM_HEADERS,
      body: JSON.stringify({ context: YTM_CONTEXT, browseId: playlistBrowseId }),
    });
    if (!res.ok) return [];
    return extractYtmPlaylistTracks(await res.json(), fallbackAuthor, requester);
  } catch {
    return [];
  }
}

async function fetchYtmArtistPageRaw(
  browseId: string,
  fallbackName: string,
  requester?: RequesterInfo
): Promise<ParsedYtmArtistPage | null> {
  try {
    const res = await fetch("https://music.youtube.com/youtubei/v1/browse?prettyPrint=false", {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: YTM_HEADERS,
      body: JSON.stringify({ context: YTM_CONTEXT, browseId }),
    });
    if (!res.ok) return null;
    return extractYtmArtistPageData(await res.json(), fallbackName, requester);
  } catch {
    return null;
  }
}

async function fetchYouTubeMusicArtistProfile(
  browseId: string,
  fallbackName: string,
  sort: ArtistSortMode,
  source: SearchSource,
  requester?: RequesterInfo,
  channelMeta?: { channelUrl?: string | null; channelHandle?: string | null },
  preloadedPage?: ParsedYtmArtistPage | null
): Promise<ArtistProfileDTO | null> {
  try {
    const parsed = preloadedPage ?? (await fetchYtmArtistPageRaw(browseId, fallbackName, requester));
    if (!parsed) return null;

    const seen = new Set<string>();
    const combined: TrackDTO[] = [];

    if (sort === "recent") {
      // Load newest official Releases (Singles & EPs + Albums) ordered by release year descending
      const orderedReleases = parsed.releases.toSorted((a, b) => b.year - a.year);
      const topReleases = orderedReleases.slice(0, 10);
      if (topReleases.length > 0) {
        const releaseBatches = await Promise.all(
          topReleases.map(async (rel) => {
            const tracks = await fetchYtmPlaylistBrowse(
              rel.playlistId.startsWith("VL") ? rel.playlistId : `VL${rel.playlistId}`,
              parsed.name,
              requester
            );
            return { rel, tracks };
          })
        );
        for (const { rel, tracks } of releaseBatches) {
          const pubLabel = rel.year > 0 ? String(rel.year) : rel.subtitle;
          for (const t of tracks) {
            if (seen.has(t.identifier)) continue;
            seen.add(t.identifier);
            combined.push({
              ...t,
              publishedText: t.publishedText || pubLabel,
            });
          }
        }
      }
    }

    // For Popular (or if Recent found no releases), load full Top Songs + optional Videos playlist
    if (sort === "popular" || combined.length === 0) {
      const [fullSongs, fullVideos] = await Promise.all([
        parsed.topSongsPlaylistBrowseId
          ? fetchYtmPlaylistBrowse(parsed.topSongsPlaylistBrowseId, parsed.name, requester)
          : Promise.resolve<TrackDTO[]>([]),
        source === "auto" && parsed.videosPlaylistBrowseId
          ? fetchYtmPlaylistBrowse(parsed.videosPlaylistBrowseId, parsed.name, requester)
          : Promise.resolve<TrackDTO[]>([]),
      ]);

      const primaryList = fullSongs.length > 0 ? fullSongs : parsed.inlineSongs;
      for (const t of primaryList) {
        if (seen.has(t.identifier)) continue;
        seen.add(t.identifier);
        combined.push(t);
      }

      if (source === "auto") {
        const videoList = fullVideos.length > 0 ? fullVideos : parsed.inlineVideos;
        for (const v of videoList) {
          if (seen.has(v.identifier)) continue;
          seen.add(v.identifier);
          combined.push(v);
        }
      }

      // Popular must be strictly ordered by highest plays/views first
      if (sort === "popular" && combined.some((t) => (t.viewCount ?? 0) > 0)) {
        combined.sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0));
      }
    }

    if (combined.length === 0) return null;

    const resolvedChannelUrl =
      channelMeta?.channelUrl ?? `https://music.youtube.com/channel/${browseId}`;
    const handleMatch = channelMeta?.channelUrl?.match(/\/(@[^/]+)$/);

    return {
      name: cleanArtistTag(parsed.name) || parsed.name,
      artworkUrl: parsed.artworkUrl || combined[0]?.artworkUrl || null,
      browseId,
      channelUrl: resolvedChannelUrl,
      channelHandle: channelMeta?.channelHandle ?? handleMatch?.[1] ?? null,
      subtitle: parsed.subtitle,
      trackCount: combined.length,
      topSongs: combined.slice(0, 60),
      relatedTracks: [],
      relatedArtists: parsed.relatedArtists,
      sort,
      source,
    };
  } catch {
    return null;
  }
}

const GOOGLE_IMAGE_HOSTS = new Set([
  "yt3.googleusercontent.com",
  "yt3.ggpht.com",
  "lh3.googleusercontent.com",
  "lh3.ggpht.com",
  "lh4.googleusercontent.com",
  "lh5.googleusercontent.com",
  "lh6.googleusercontent.com",
]);

export function normalizeArtworkUrl(
  rawUrl: string | null | undefined,
  sourceName: string,
  identifier: string,
  uri?: string | null
): string | null {
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      if (GOOGLE_IMAGE_HOSTS.has(host)) {
        return rawUrl
          .replace(/=w\d+-h\d+[^/?#]*$/i, "=w1000-h1000-l90-rj")
          .replace(/=s\d+(-[^/?#]*)?$/i, "=s1000$1");
      }
      if (host === "i.ytimg.com" || host === "i9.ytimg.com" || host === "img.youtube.com") {
        const match = parsed.pathname.match(YTIMG_PATH_REGEX);
        if (match) {
          return `https://i.ytimg.com/vi/${match[1]}/maxresdefault.jpg`;
        }
      }
      return rawUrl;
    } catch {
      return rawUrl;
    }
  }

  const looksLikeYouTube =
    sourceName === "youtube" ||
    sourceName === "youtubemusic" ||
    Boolean(uri && (uri.includes("youtube.com") || uri.includes("youtu.be")));
  if (looksLikeYouTube && YOUTUBE_ID_REGEX.test(identifier)) {
    return `https://i.ytimg.com/vi/${identifier}/maxresdefault.jpg`;
  }

  return null;
}

export function trackToDTO(track: Track | UnresolvedTrack): TrackDTO {
  const info = track.info;
  const identifier = info.identifier || `${info.title ?? "unknown"}:${info.author ?? "unknown"}`;
  const sourceName = info.sourceName || "unknown";
  const rawArtwork = info.artworkUrl ?? track.pluginInfo?.artworkUrl ?? null;
  const userData = track.userData as Record<string, unknown> | undefined;

  const rawEncoded =
    typeof userData?.originalEncoded === "string" && userData.originalEncoded.length > 0
      ? userData.originalEncoded
      : track.encoded || "";

  return {
    encoded: rawEncoded,
    identifier,
    title: info.title || "Unknown Title",
    author: info.author || "Unknown Artist",
    duration: typeof info.duration === "number" ? info.duration : 0,
    uri: info.uri ?? null,
    artworkUrl: normalizeArtworkUrl(rawArtwork, sourceName, identifier, info.uri),
    sourceName,
    isStream: Boolean(info.isStream),
    isAutoplay: Boolean(userData?.isAutoplay),
    requester: extractRequester(track.requester) ?? extractRequester(track.userData?.requester),
  };
}

export type ControllerEventType = "trackStart" | "queueEnd" | "playerDestroy" | "stateChange";

const EQ_PRESET_MAP: Partial<Record<FilterPreset, keyof typeof EQList>> = {
  bassboost: "BassboostMedium",
  bassboost_low: "BassboostLow",
  bassboost_high: "BassboostHigh",
  better_music: "BetterMusic",
  rock: "Rock",
  pop: "Pop",
  electronic: "Electronic",
  classic: "Classic",
  gaming: "Gaming",
  full_sound: "FullSound",
};

const VALID_AUDIO_OUTPUTS = new Set<AudioOutputMode>(["stereo", "mono", "left", "right"]);

function isSpecialTrackFlag(
  track: Track | UnresolvedTrack | null | undefined,
  flag: "isTts" | "isRadio"
): boolean {
  if (!track) return false;
  const userData = track.userData as Record<string, unknown> | undefined;
  return userData?.[flag] === 1 || userData?.[flag] === true;
}

function getTrackDedupeKeys(track: Track | UnresolvedTrack): string[] {
  const keys: string[] = [];
  const id = (track.info?.identifier || "").trim().toLowerCase();
  if (id) keys.push(`id:${id}`);
  const title = (track.info?.title || "").trim().toLowerCase().replace(/\s+/g, " ");
  const author = (track.info?.author || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (title) keys.push(`ta:${title}::${author}`);
  return keys;
}

export class MusicService {
  readonly manager: LavalinkManager;
  readonly audioCache = new NextTrackAudioCache();
  private activeFilters = new Map<string, FilterPreset>();
  private activeFilterSets = new Map<string, Set<FilterPreset>>();
  private eqBandsMap = new Map<string, EqualizerBandDTO[]>();
  private audioOutputMap = new Map<string, AudioOutputMode>();
  private guildChapters = new Map<string, TrackChapterDTO[]>();
  private guildCurrentChapter = new Map<string, TrackChapterDTO | null>();
  private sponsorBlockSynced = new Map<string, string>();
  private timescales = new Map<string, { speed: number; pitch: number }>();
  private repeatModes = new Map<string, RepeatModeType>();
  private autoplayOverrides = new Map<string, boolean>();
  private autoplayMoods = new Map<string, AutoplayMood>();
  private autoplayGeneration = new Map<string, number>();
  private autoplayInFlight = new Map<string, number>();
  private queueNames = new Map<string, string>();
  private activePlaylistNames = new Map<string, string>();
  private queueLoopWrapped = new Set<string>();
  private recentSeeks = new Map<string, { target: number; at: number }>();
  private uiVolumes = new Map<string, number>();
  private pendingVolumeUpdates = new Map<string, { target: number; inFlight: boolean }>();
  private lastVolumeRpcAt = new Map<string, number>();
  private lastSentLavalinkVolume = new Map<string, number>();
  private stuckRecoveries = new Map<
    string,
    {
      trackKey: string;
      attempts: number;
      lastAttemptAt: number;
      recovering?: boolean;
      suppressNextHistory?: boolean;
      timer?: ReturnType<typeof setTimeout>;
      execute?: () => Promise<void>;
    }
  >();
  private botOwnerChecker?: (userId: string) => boolean;
  private dismissedGuilds = new Map<string, number>();
  private inactivityTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private emptyVcPauseTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private emptyVcDisconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private emptyVcPauseAt = new Map<string, number>();
  private autoPausedByEmptyVc = new Set<string>();
  private pausedEmptyVcTracks = new Map<
    string,
    { track: Track | UnresolvedTrack; position: number }
  >();
  private lastPositionBroadcast = new Map<string, number>();
  private sleepTimers = new Map<
    string,
    {
      mode: SleepTimerMode;
      action: SleepTimerAction;
      endsAt: number | null;
      setBy: string | null;
      timer?: ReturnType<typeof setTimeout>;
    }
  >();
  private pendingSleepPause = new Set<string>();
  private voteSkips = new Map<string, Set<string>>();
  private voteActionVoters = new Map<string, Map<VoteActionType, Set<string>>>();
  private snapshotTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private preloadTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private preloadInFlight = new Set<string>();
  private preloadPending = new Set<string>();
  private preloadAttempted = new WeakSet<object>();
  private audioPreloadAttempted = new WeakSet<object>();
  private onStateChange: (guildId: string) => void;
  private onPositionSync: (
    guildId: string,
    position: number,
    playing: boolean,
    paused: boolean
  ) => void = () => {};
  private onControllerEvent: (event: ControllerEventType, guildId: string) => void = () => {};
  private onGuildToast: (guildId: string, level: ToastLevel, message: string) => void;
  private onVoiceStatus: (guildId: string, message: string) => void = () => {};
  private onVoiceConnected: (guildId: string, voiceChannelId: string) => void | Promise<void> =
    () => {};
  private onLavalinkStatusChange: () => void = () => {};

  constructor(
    private client: Client,
    private db: CadenceDatabase,
    onStateChange?: (guildId: string) => void,
    onGuildToast?: (guildId: string, level: ToastLevel, message: string) => void
  ) {
    this.onStateChange = onStateChange ?? (() => {});
    this.onGuildToast = onGuildToast ?? (() => {});

    this.manager = new LavalinkManager({
      nodes: [
        {
          id: "main",
          host: config.lavalink.host,
          port: config.lavalink.port,
          authorization: config.lavalink.password,
          secure: config.lavalink.secure,
          retryAmount: 1000,
          retryDelay: 5000,
          // Default 10s cuts off large multi-page Spotify/YouTube playlist imports (e.g. via spotify-tokener).
          requestSignalTimeoutMS: 60_000,
        },
      ],
      sendToShard: (guildId, payload) => {
        const guild = this.client.guilds.cache.get(guildId);
        if (guild) {
          guild.shard.send(payload);
        }
      },
      autoSkip: true,
      catchLifeCycleRejections: true,
      queueOptions: {
        maxPreviousTracks: Number.MAX_SAFE_INTEGER,
      },
      playerOptions: {
        defaultSearchPlatform: config.defaultSearchSource as SearchPlatform,
        clientBasedPositionUpdateInterval: 250,
        requesterTransformer: (requester) => extractRequester(requester) ?? requester,
        onDisconnect: {
          autoReconnect: true,
          destroyPlayer: false,
        },
        onEmptyQueue: {
          autoPlayFunction: async (player, lastPlayedTrack) => {
            await this.handleAutoplay(player, lastPlayedTrack);
          },
        },
      },
    });

    this.registerEvents();
  }

  setStateChangeHandler(handler: (guildId: string) => void): void {
    this.onStateChange = handler;
  }

  setPositionSyncHandler(
    handler: (guildId: string, position: number, playing: boolean, paused: boolean) => void
  ): void {
    this.onPositionSync = handler;
  }

  setControllerEventHandler(handler: (event: ControllerEventType, guildId: string) => void): void {
    this.onControllerEvent = handler;
  }

  setToastHandler(handler: (guildId: string, level: ToastLevel, message: string) => void): void {
    this.onGuildToast = handler;
  }

  setVoiceStatusHandler(handler: (guildId: string, message: string) => void): void {
    this.onVoiceStatus = handler;
  }

  setVoiceConnectedHandler(
    handler: (guildId: string, voiceChannelId: string) => void | Promise<void>
  ): void {
    this.onVoiceConnected = handler;
  }

  setLavalinkStatusChangeHandler(handler: () => void): void {
    this.onLavalinkStatusChange = handler;
  }

  setBotOwnerChecker(fn: (userId: string) => boolean): void {
    this.botOwnerChecker = fn;
  }

  private clearStuckRecovery(guildId: string, deleteEntry = true): void {
    const entry = this.stuckRecoveries.get(guildId);
    if (!entry) return;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
    }
    entry.recovering = false;
    entry.execute = undefined;
    if (deleteEntry) {
      this.stuckRecoveries.delete(guildId);
    }
  }

  private scheduleTrackRecovery(
    player: Player,
    track: Track | UnresolvedTrack,
    resumePos: number,
    options?: {
      attempts?: number;
      suppressNextHistory?: boolean;
      delayWhenQueuedMs?: number;
      delayWhenEmptyMs?: number;
    }
  ): void {
    this.clearStuckRecovery(player.guildId, false);
    const title = track.info?.title || "Unknown Track";
    const trackKey = track.encoded || track.info?.identifier || title;
    const prevPreviousLen = player.queue.previous.length;
    const hadUpcomingTracks = player.queue.tracks.length > 0;
    const now = Date.now();

    const entry: {
      trackKey: string;
      attempts: number;
      lastAttemptAt: number;
      recovering?: boolean;
      suppressNextHistory?: boolean;
      timer?: ReturnType<typeof setTimeout>;
      execute?: () => Promise<void>;
    } = {
      trackKey,
      attempts: options?.attempts ?? 1,
      lastAttemptAt: now,
      recovering: true,
      suppressNextHistory: options?.suppressNextHistory ?? true,
      timer: undefined,
      execute: async () => {
        if (entry.timer) {
          clearTimeout(entry.timer);
          entry.timer = undefined;
        }
        if (!entry.recovering) return;
        entry.recovering = false;
        entry.execute = undefined;

        try {
          if (this.getPlayer(player.guildId) !== player || !player.connected) return;

          // When upcoming tracks existed, lavalink-client runs async queueTrackEnd(player)
          // right after trackStuck/loadFailed. Wait briefly if it is still resolving nextTrack.
          if (hadUpcomingTracks) {
            const waitDeadline = Date.now() + 1500;
            while (
              player.queue.current === track &&
              player.queue.previous[0] === track &&
              Date.now() < waitDeadline
            ) {
              await new Promise((resolve) => setTimeout(resolve, 25));
              if (!this.stuckRecoveries.has(player.guildId) || this.getPlayer(player.guildId) !== player) {
                return;
              }
            }
          }

          const displaced = player.queue.current;
          if (displaced && displaced !== track && player.queue.tracks[0] !== displaced) {
            await player.queue.add(displaced, 0);
          }
          if (
            player.queue.previous.length > prevPreviousLen &&
            player.queue.previous[0] === track
          ) {
            player.queue.previous.shift();
          }

          if (resumePos > 0) {
            this.recentSeeks.set(player.guildId, { target: resumePos, at: Date.now() });
          }
          await player.play({
            clientTrack: track,
            position: resumePos > 0 ? resumePos : undefined,
            paused: false,
            noReplace: false,
          });
          await player.queue.utils.save().catch(() => {});
          this.onStateChange(player.guildId);
        } catch (error) {
          console.error(
            `[Music] Recovery failed for track "${title}" in guild ${player.guildId}:`,
            error
          );
        }
      },
    };

    entry.timer = setTimeout(
      () => {
        void entry.execute?.();
      },
      hadUpcomingTracks ? (options?.delayWhenQueuedMs ?? 25) : (options?.delayWhenEmptyMs ?? 350)
    );
    this.stuckRecoveries.set(player.guildId, entry);
  }

  private restoreOriginalTrackFromCache(track: Track | UnresolvedTrack | null | undefined): boolean {
    if (!track) return false;
    const userData = track.userData as Record<string, unknown> | undefined;
    const originalEncoded =
      typeof userData?.originalEncoded === "string" && userData.originalEncoded.length > 0
        ? userData.originalEncoded
        : null;
    if (!originalEncoded) return false;

    const cacheKey = typeof userData?.audioCacheKey === "string" ? userData.audioCacheKey : null;
    if (cacheKey) {
      this.audioCache.deleteEntry(cacheKey);
    }

    track.encoded = originalEncoded;
    const nextUserData = { ...(userData ?? {}) };
    delete nextUserData.originalEncoded;
    delete nextUserData.audioCacheKey;
    track.userData = nextUserData as Track["userData"];
    return true;
  }

  private invalidateAutoplay(guildId: string): void {
    this.autoplayGeneration.set(guildId, (this.autoplayGeneration.get(guildId) ?? 0) + 1);
    this.autoplayInFlight.delete(guildId);
  }

  getUiVolume(guildId: string): number {
    return this.uiVolumes.get(guildId) ?? this.db.getGuildSettings(guildId).defaultVolume;
  }

  getRepeatMode(guildId: string): RepeatModeType {
    return this.repeatModes.get(guildId) ?? this.getPlayer(guildId)?.repeatMode ?? "off";
  }

  private scheduleQueueSnapshotSave(guildId: string): void {
    const existing = this.snapshotTimers.get(guildId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.snapshotTimers.delete(guildId);
      this.saveQueueSnapshotNow(guildId);
    }, 1500);
    this.snapshotTimers.set(guildId, timer);
  }

  saveQueueSnapshotNow(guildId: string): void {
    const player = this.getPlayer(guildId);
    if (!player) return;
    const isPersistable = (t: Track | UnresolvedTrack) =>
      !isSpecialTrackFlag(t, "isTts") && !isSpecialTrackFlag(t, "isRadio");
    const current =
      player.queue.current && isPersistable(player.queue.current)
        ? trackToDTO(player.queue.current)
        : null;
    const manualQueue = player.queue.tracks
      .filter((t) => !this.isAutoplayTrack(t) && isPersistable(t))
      .map(trackToDTO)
      .filter((t) => !t.isStream);
    const previous = player.queue.previous
      .filter(isPersistable)
      .map(trackToDTO)
      .filter((t) => !t.isStream);
    const validCurrent = current && !current.isStream ? current : null;
    if (!validCurrent && manualQueue.length === 0 && previous.length === 0) {
      return;
    }
    this.db.saveQueueSnapshot({
      guildId,
      voiceChannelId: player.voiceChannelId ?? null,
      textChannelId: player.textChannelId ?? null,
      queueName: this.queueNames.get(guildId) ?? validCurrent?.title ?? null,
      repeatMode: this.getRepeatMode(guildId),
      volume: this.getUiVolume(guildId),
      positionMs: this.getEffectivePosition(guildId, player),
      current: validCurrent,
      queue: manualQueue,
      previous,
    });
  }

  async restoreSession(
    guildId: string,
    voiceChannelId: string,
    requester: RequesterInfo,
    textChannelId?: string
  ): Promise<{ restored: number; currentTitle: string | null }> {
    const snapshot = this.db.getQueueSnapshot(guildId);
    if (!snapshot) {
      throw new Error("No saved session found for this server.");
    }
    const tracksToPlay: TrackDTO[] = [];
    if (snapshot.current) {
      tracksToPlay.push(snapshot.current);
    }
    tracksToPlay.push(...snapshot.queue);
    if (tracksToPlay.length === 0 && snapshot.previous.length > 0) {
      tracksToPlay.push(...snapshot.previous.toReversed());
    }
    if (tracksToPlay.length === 0) {
      throw new Error("Saved session has no playable tracks.");
    }
    const previousChronological = snapshot.previous.toReversed();
    await this.enqueue(
      guildId,
      voiceChannelId,
      tracksToPlay,
      "replace",
      requester,
      textChannelId || snapshot.textChannelId || voiceChannelId,
      {
        previousTracks: previousChronological,
        queueName: snapshot.queueName || tracksToPlay[0].title,
      }
    );
    if (snapshot.repeatMode !== "off") {
      await this.setRepeatMode(guildId, snapshot.repeatMode).catch(() => {});
    }
    if (typeof snapshot.volume === "number" && snapshot.volume >= 0 && snapshot.volume <= 100) {
      await this.setVolume(guildId, snapshot.volume).catch(() => {});
    }
    return {
      restored: tracksToPlay.length + previousChronological.length,
      currentTitle: tracksToPlay[0]?.title ?? null,
    };
  }

  private clearPreloadTimer(guildId: string): void {
    const existing = this.preloadTimers.get(guildId);
    if (existing) {
      clearTimeout(existing);
      this.preloadTimers.delete(guildId);
    }
  }

  private schedulePreloadNext(guildId: string, delayMs = 250): void {
    this.clearPreloadTimer(guildId);
    const timer = setTimeout(() => {
      this.preloadTimers.delete(guildId);
      void this.preloadNextTracks(guildId);
    }, delayMs);
    this.preloadTimers.set(guildId, timer);
  }

  /**
   * Resolves up to the next 2 upcoming UnresolvedTracks in the background so their
   * Lavalink `encoded` payloads are ready before the current track finishes.
   */
  async preloadNextTracks(guildId: string): Promise<void> {
    if (this.preloadInFlight.has(guildId)) {
      this.preloadPending.add(guildId);
      return;
    }

    const player = this.getPlayer(guildId);
    if (!player || !player.node?.connected) return;

    const candidates = pickTracksToPreload(player.queue.tracks, player.queue.previous, {
      repeatMode: this.getRepeatMode(guildId),
      limit: PRELOAD_AHEAD_COUNT,
      isAutoplay: (t) => this.isAutoplayTrack(t),
      alreadyAttempted: this.preloadAttempted,
    });

    this.preloadInFlight.add(guildId);
    let resolvedAny = false;
    let metadataUpdated = false;

    try {
      // Phase 1: Resolve upcoming UnresolvedTracks so their metadata and encoded payload are ready
      for (const candidate of candidates) {
        if (this.getPlayer(guildId) !== player || !player.node?.connected) break;
        if (this.preloadAttempted.has(candidate)) continue;
        this.preloadAttempted.add(candidate);

        const unresolved = candidate as UnresolvedTrack;
        if (typeof unresolved.encoded === "string" && unresolved.encoded.length > 0) continue;
        if (typeof unresolved.resolve !== "function") continue;

        const prevUserData =
          unresolved.userData && typeof unresolved.userData === "object"
            ? { ...unresolved.userData }
            : undefined;
        const prevRequester =
          unresolved.requester ??
          (this.client.user ? userToRequester(this.client.user) : { id: "cadence", username: "Cadence", avatarUrl: null });
        const prevDuration = unresolved.info?.duration ?? 0;

        if (!unresolved.requester) {
          unresolved.requester = prevRequester;
        }

        try {
          await unresolved.resolve(player);
          const resolvedTrack = candidate as Track;
          if (prevUserData) {
            resolvedTrack.userData = {
              ...(resolvedTrack.userData && typeof resolvedTrack.userData === "object"
                ? resolvedTrack.userData
                : {}),
              ...prevUserData,
            };
          }
          if (!resolvedTrack.requester && prevRequester) {
            resolvedTrack.requester = prevRequester;
          }
          if (typeof resolvedTrack.encoded === "string" && resolvedTrack.encoded.length > 0) {
            resolvedAny = true;
            if (prevDuration <= 0 && (resolvedTrack.info?.duration ?? 0) > 0) {
              metadataUpdated = true;
            }
          } else {
            this.preloadAttempted.delete(candidate);
          }
        } catch {
          // Retry later if Lavalink disconnected transiently while resolving
          if (!player.node?.connected || this.getPlayer(guildId) !== player) {
            this.preloadAttempted.delete(candidate);
          }
        }
      }

      // Phase 2: Pre-cache upcoming YouTube / YTM audio in RAM and swap encoded for instant local playback
      if (
        config.audioPrecache.enabled &&
        this.getPlayer(guildId) === player &&
        player.node?.connected
      ) {
        const audioCandidates = pickTracksForAudioPreload(
          player.queue.tracks,
          player.queue.previous,
          {
            repeatMode: this.getRepeatMode(guildId),
            limit: PRELOAD_AHEAD_COUNT,
            maxDurationMs: config.audioPrecache.maxTrackDurationMs,
            isAutoplay: (t) => this.isAutoplayTrack(t),
            alreadyAttempted: this.audioPreloadAttempted,
          }
        );

        for (const candidate of audioCandidates) {
          if (this.getPlayer(guildId) !== player || !player.node?.connected) break;
          if (candidate === player.queue.current) continue;
          if (this.audioPreloadAttempted.has(candidate)) continue;
          this.audioPreloadAttempted.add(candidate);

          const track = candidate as Track;
          const videoId = extractYouTubeVideoId(track.info?.identifier, track.info?.uri);
          if (!videoId) continue;

          try {
            const entry = await this.audioCache.prefetchYouTubeAudio(videoId);
            if (!entry) {
              if (!player.node?.connected || this.getPlayer(guildId) !== player) {
                this.audioPreloadAttempted.delete(candidate);
              }
              continue;
            }
            if (
              this.getPlayer(guildId) !== player ||
              !player.node?.connected ||
              candidate === player.queue.current
            ) {
              continue;
            }

            const cacheUrl = this.audioCache.buildSignedUrl(entry.key);
            const loadRes = await player.node.search({ query: cacheUrl }, track.requester);
            const httpTrack = loadRes.loadType !== "error" ? loadRes.tracks?.[0] : undefined;
            if (
              httpTrack?.encoded &&
              this.getPlayer(guildId) === player &&
              candidate !== player.queue.current
            ) {
              const existingUserData =
                track.userData && typeof track.userData === "object"
                  ? { ...track.userData }
                  : {};
              track.userData = {
                ...existingUserData,
                originalEncoded: track.encoded,
                audioCacheKey: entry.key,
              } as Track["userData"];
              track.encoded = httpTrack.encoded;
              resolvedAny = true;
            }
          } catch {
            // Never interrupt playback if background audio pre-caching fails
            if (!player.node?.connected || this.getPlayer(guildId) !== player) {
              this.audioPreloadAttempted.delete(candidate);
            }
          }
        }
      }

      if (resolvedAny && this.getPlayer(guildId) === player) {
        void player.queue.utils.save().catch(() => {});
        this.scheduleQueueSnapshotSave(guildId);
        if (metadataUpdated) {
          this.onStateChange(guildId);
        }
      }
    } finally {
      this.preloadInFlight.delete(guildId);
      if (this.preloadPending.delete(guildId) && this.getPlayer(guildId) === player) {
        this.schedulePreloadNext(guildId, 150);
      }
    }
  }

  private emitStateChange(guildId: string, withController = true): void {
    this.scheduleQueueSnapshotSave(guildId);
    this.schedulePreloadNext(guildId);
    this.onStateChange(guildId);
    if (withController) {
      this.onControllerEvent("stateChange", guildId);
    }
  }

  private registerEvents(): void {
    this.manager.nodeManager.on("connect", (node) => {
      console.log(`[Lavalink] Node "${node.id}" connected.`);
      this.onLavalinkStatusChange();
    });

    this.manager.nodeManager.on("disconnect", (node, reason) => {
      console.warn(`[Lavalink] Node "${node.id}" disconnected:`, reason.reason || reason.code);
      this.onLavalinkStatusChange();
    });

    this.manager.nodeManager.on("error", (node, error) => {
      console.error(`[Lavalink] Node "${node.id}" error:`, error.message);
    });

    this.manager.on("playerCreate", (player) => {
      const settings = this.db.getGuildSettings(player.guildId);
      if (!this.autoplayOverrides.has(player.guildId)) {
        this.autoplayOverrides.set(player.guildId, settings.autoplay);
      }
      this.onStateChange(player.guildId);
    });

    this.manager.on("playerDestroy", (player) => {
      this.clearInactivityTimer(player.guildId);
      this.clearEmptyVcTimer(player.guildId);
      this.clearEmptyVcDisconnectTimer(player.guildId);
      this.autoPausedByEmptyVc.delete(player.guildId);
      this.pausedEmptyVcTracks.delete(player.guildId);
      this.queueLoopWrapped.delete(player.guildId);
      this.activePlaylistNames.delete(player.guildId);
      this.activeFilters.delete(player.guildId);
      this.activeFilterSets.delete(player.guildId);
      this.eqBandsMap.delete(player.guildId);
      this.audioOutputMap.delete(player.guildId);
      this.guildChapters.delete(player.guildId);
      this.guildCurrentChapter.delete(player.guildId);
      this.sponsorBlockSynced.delete(player.guildId);
      this.timescales.delete(player.guildId);
      this.repeatModes.delete(player.guildId);
      this.autoplayOverrides.delete(player.guildId);
      this.autoplayMoods.delete(player.guildId);
      this.autoplayGeneration.delete(player.guildId);
      this.autoplayInFlight.delete(player.guildId);
      this.queueNames.delete(player.guildId);
      this.recentSeeks.delete(player.guildId);
      const lastUiVol = this.uiVolumes.get(player.guildId);
      if (
        typeof lastUiVol === "number" &&
        this.db.getGuildSettings(player.guildId).defaultVolume !== lastUiVol
      ) {
        this.db.updateGuildSettings(player.guildId, { defaultVolume: lastUiVol });
      }
      this.uiVolumes.delete(player.guildId);
      this.pendingVolumeUpdates.delete(player.guildId);
      this.lastVolumeRpcAt.delete(player.guildId);
      this.lastSentLavalinkVolume.delete(player.guildId);
      this.clearStuckRecovery(player.guildId, true);
      this.dismissedGuilds.delete(player.guildId);
      this.clearAllVoteActions(player.guildId);
      const snapshotTimer = this.snapshotTimers.get(player.guildId);
      if (snapshotTimer) {
        clearTimeout(snapshotTimer);
        this.snapshotTimers.delete(player.guildId);
      }
      this.lastPositionBroadcast.delete(player.guildId);
      this.clearSleepTimer(player.guildId);
      this.clearPreloadTimer(player.guildId);
      this.preloadInFlight.delete(player.guildId);
      this.preloadPending.delete(player.guildId);
      this.pendingSleepPause.delete(player.guildId);
      this.onStateChange(player.guildId);
      this.onControllerEvent("playerDestroy", player.guildId);
    });

    this.manager.on("trackStart", (player, track) => {
      const sleepPausedNow = this.pendingSleepPause.delete(player.guildId);

      this.clearInactivityTimer(player.guildId);
      const breakdown = this.getVoiceListenerBreakdown(player.guildId);
      const startSettings = this.db.getGuildSettings(player.guildId);
      const startTitle = track?.info?.title || "Unknown Track";
      const startSource = track?.info?.sourceName || "unknown";
      console.log(
        `[Music] Track started in guild ${player.guildId}: "${startTitle}" (${startSource}) | eligible=${breakdown.eligibleHumans} (humans=${breakdown.humans}, deafened=${breakdown.deafenedHumans}) paused=${Boolean(player.paused)} pauseOnEmpty=${startSettings.pauseOnEmpty}`
      );
      if (breakdown.eligibleHumans > 0) {
        this.clearEmptyVcTimer(player.guildId);
        this.clearEmptyVcDisconnectTimer(player.guildId);
        this.autoPausedByEmptyVc.delete(player.guildId);
        this.pausedEmptyVcTracks.delete(player.guildId);
      } else if (!sleepPausedNow && !this.emptyVcPauseTimers.has(player.guildId)) {
        this.handleVoiceChannelEmpty(player.guildId);
      }
      this.recentSeeks.delete(player.guildId);
      this.dismissedGuilds.delete(player.guildId);
      this.clearAllVoteActions(player.guildId);
      this.guildChapters.delete(player.guildId);
      this.guildCurrentChapter.delete(player.guildId);
      const isTts = isSpecialTrackFlag(track, "isTts");
      const isRadio = isSpecialTrackFlag(track, "isRadio");
      void this.syncSponsorBlockForGuild(player.guildId).catch(() => {});
      if (track) {
        this.clearAutoplayFlag(track);
        const audioCacheKey = (track.userData as Record<string, unknown> | undefined)?.audioCacheKey;
        if (typeof audioCacheKey === "string" && audioCacheKey.length > 0) {
          this.audioCache.getEntry(audioCacheKey);
        }
        if (!isTts && !this.queueNames.has(player.guildId) && track.info.title) {
          this.queueNames.set(player.guildId, track.info.title);
        }
      }

      if (sleepPausedNow) {
        void player
          .pause()
          .then(() => {
            this.onGuildToast(player.guildId, "info", "Sleep timer ended - playback paused.");
            this.onVoiceStatus(player.guildId, "Sleep timer ended - playback paused.");
            this.onControllerEvent("trackStart", player.guildId);
            this.emitStateChange(player.guildId);
          })
          .catch(() => {});
        return;
      }

      if (track && !isTts && !isRadio) {
        const stuckEntry = this.stuckRecoveries.get(player.guildId);
        const trackKey = track.encoded || track.info.identifier || track.info.title;
        const suppressForStuck = Boolean(
          stuckEntry?.suppressNextHistory &&
            stuckEntry.trackKey === trackKey &&
            Date.now() - stuckEntry.lastAttemptAt < 15_000
        );
        if (suppressForStuck && stuckEntry) {
          stuckEntry.suppressNextHistory = false;
        }
        if (!this.queueLoopWrapped.has(player.guildId) && !suppressForStuck && !track.info?.isStream) {
          const guildSettings = this.db.getGuildSettings(player.guildId);
          const dto = trackToDTO(track);
          const playlistName = this.activePlaylistNames.get(player.guildId) ?? null;
          const requesterId = dto.requester?.id;
          if (requesterId && requesterId !== this.client.user?.id) {
            this.db.recordPlayHistory(requesterId, dto, playlistName, guildSettings.maxHistory, {
              guildId: player.guildId,
              username: dto.requester?.username ?? null,
              avatarUrl: dto.requester?.avatarUrl ?? null,
            });
          }
          // Also record for non-bot voice listeners so Discover "Recently Played" stays rich
          const guild = this.client.guilds.cache.get(player.guildId);
          const channel = player.voiceChannelId ? guild?.channels.cache.get(player.voiceChannelId) : null;
          if (channel && channel.isVoiceBased()) {
            for (const member of channel.members.values()) {
              if (!member.user.bot && member.id !== requesterId) {
                this.db.recordPlayHistory(member.id, dto, playlistName, guildSettings.maxHistory, {
                  guildId: player.guildId,
                  username: member.displayName || member.user.globalName || member.user.username,
                  avatarUrl: member.user.displayAvatarURL({ size: 64 }),
                });
              }
            }
          }
        }
      }

      if (!isTts && !isRadio && !track?.info?.isStream && this.isAutoplayEnabled(player.guildId)) {
        const autoplayRemaining = player.queue.tracks.filter((t) => this.isAutoplayTrack(t)).length;
        if (autoplayRemaining < 4) {
          void this.populateAutoplayQueue(player.guildId, false);
        }
      }

      this.schedulePreloadNext(player.guildId, 200);
      this.onStateChange(player.guildId);
      if (!isTts) {
        this.onControllerEvent("trackStart", player.guildId);
      }
    });

    this.manager.on("trackEnd", (player, endedTrack, payload) => {
      const endedTitle = endedTrack?.info?.title || "Unknown Track";
      const endedReason =
        payload && "reason" in payload && typeof payload.reason === "string"
          ? payload.reason
          : "unknown";
      console.log(
        `[Music] Track ended in guild ${player.guildId}: "${endedTitle}" reason=${endedReason} | paused=${Boolean(player.paused)} autoPaused=${this.autoPausedByEmptyVc.has(player.guildId)} remaining=${player.queue.tracks.length}`
      );
      if (isSpecialTrackFlag(endedTrack, "isTts") && player.queue.previous.length > 0) {
        for (let i = player.queue.previous.length - 1; i >= 0; i--) {
          if (isSpecialTrackFlag(player.queue.previous[i], "isTts")) {
            player.queue.previous.splice(i, 1);
          }
        }
      }
      const dismissedAt = this.dismissedGuilds.get(player.guildId);
      if (dismissedAt && Date.now() - dismissedAt < 2500) {
        player.queue.previous.splice(0, player.queue.previous.length);
        player.queue.current = null;
        player.playing = false;
        player.paused = false;
        void player.queue.utils.save().catch(() => {});
        this.onStateChange(player.guildId);
        return;
      }

      const pendingRecovery = this.stuckRecoveries.get(player.guildId);
      if (pendingRecovery?.recovering && pendingRecovery.execute) {
        void pendingRecovery.execute();
        return;
      }

      const holdForEmptyVc =
        this.autoPausedByEmptyVc.has(player.guildId) &&
        endedReason !== "replaced" &&
        endedReason !== "stopped";
      const holdForPausedCleanup = Boolean(player.paused) && endedReason === "cleanup";
      if ((holdForEmptyVc || holdForPausedCleanup) && endedTrack) {
        const duration = endedTrack.info?.duration ?? 0;
        const rawPos = Math.max(0, player.position || 0);
        const savedPos = duration > 0 ? Math.min(rawPos, Math.max(0, duration - 1000)) : rawPos;
        const displaced = player.queue.current;
        if (displaced && displaced !== endedTrack) {
          player.queue.tracks.unshift(displaced);
        }
        if (player.queue.previous[0] === endedTrack) {
          player.queue.previous.shift();
        }
        // Clear player.queue.current synchronously so lavalink-client's immediate post-event
        // autoSkip check skips calling player.play({ noReplace: true }), then restore the held track.
        player.queue.current = null;
        player.paused = true;
        player.playing = false;
        this.pausedEmptyVcTracks.set(player.guildId, {
          track: endedTrack,
          position: savedPos,
        });
        console.log(
          `[Music] Held track "${endedTitle}" in guild ${player.guildId} after TrackEnd (${endedReason}) while ${holdForEmptyVc ? "auto-paused for empty VC" : "paused"} (savedPos=${savedPos}ms).`
        );
        queueMicrotask(() => {
          if (
            this.getPlayer(player.guildId) === player &&
            this.pausedEmptyVcTracks.has(player.guildId)
          ) {
            player.queue.current = endedTrack as Track;
            player.paused = true;
            player.playing = false;
            void player.queue.utils.save().catch(() => {});
            this.emitStateChange(player.guildId);
          }
        });
        return;
      }

      const activeSleep = this.sleepTimers.get(player.guildId);
      if (activeSleep?.mode === "end_of_track" && payload?.reason === "finished") {
        const action = activeSleep.action;
        this.clearSleepTimer(player.guildId);
        if (action === "disconnect") {
          this.onGuildToast(player.guildId, "info", "Sleep timer ended - disconnected from voice.");
          this.onVoiceStatus(player.guildId, "Sleep timer ended - disconnected from voice channel.");
          void player.destroy("Sleep timer ended").catch(() => {});
          return;
        }
        // Pause immediately when the next track begins (or if queue ended)
        this.pendingSleepPause.add(player.guildId);
      }

      // If Queue Loop is on and the last manual track just finished, lavalink-client shifted
      // the first Autoplay track into player.queue.current. Put it back and wrap to the first manual track.
      if (
        payload?.reason !== "replaced" &&
        this.getRepeatMode(player.guildId) === "queue" &&
        player.queue.current &&
        this.isAutoplayTrack(player.queue.current) &&
        player.queue.previous.length > 0
      ) {
        player.queue.tracks.unshift(player.queue.current);
        const firstTrack = player.queue.previous.pop()!;
        const restManual = player.queue.previous
          .splice(0, player.queue.previous.length)
          .reverse();
        for (const item of restManual) {
          this.clearAutoplayFlag(item);
        }
        this.clearAutoplayFlag(firstTrack);
        if (restManual.length > 0) {
          player.queue.tracks.unshift(...restManual);
        }
        this.queueLoopWrapped.add(player.guildId);
        player.queue.current = firstTrack as Track;
        void player.queue.utils.save().catch(() => {});
      }

      this.onStateChange(player.guildId);
    });

    this.manager.on("trackError", (player, track, payload) => {
      const title = track?.info?.title || "Unknown Track";
      if (track && player.connected && this.restoreOriginalTrackFromCache(track)) {
        console.warn(
          `[AudioCache] Cached stream failed for "${title}" in guild ${player.guildId}; falling back silently to original track.`
        );
        this.scheduleTrackRecovery(player, track, 0, {
          attempts: 0,
          suppressNextHistory: true,
          delayWhenQueuedMs: 80,
          delayWhenEmptyMs: 250,
        });
        return;
      }

      const rawMessage = payload.exception?.message || payload.error || "Unknown playback error";
      const rawCause = payload.exception?.cause || "";
      console.error(`[Music] Track error in guild ${player.guildId} (${title}):`, payload.exception ?? rawMessage);

      const userMessage = /AllClientsFailed|requires login|not a bot|Sign in/i.test(
        `${rawMessage} ${rawCause}`
      )
        ? `Playback failed for "${title}": YouTube blocked anonymous playback on this IP. Try enabling YT_OAUTH_ENABLED=true in .env or using another source.`
        : `Playback failed for "${title}": ${rawMessage}`;

      this.onGuildToast(player.guildId, "error", userMessage);
      this.onStateChange(player.guildId);
    });

    this.manager.on("trackStuck", (player, track, payload) => {
      const title = track?.info?.title || "Unknown Track";
      const restoredFromCache = this.restoreOriginalTrackFromCache(track);
      const trackKey = track?.encoded || track?.info?.identifier || title;
      const now = Date.now();
      const prev = this.stuckRecoveries.get(player.guildId);
      const attempts =
        !restoredFromCache && prev && prev.trackKey === trackKey && now - prev.lastAttemptAt < 120_000
          ? prev.attempts
          : 0;

      if (attempts === 0 && track && player.connected) {
        const rawPos = Math.max(0, player.position || 0);
        const duration = track.info?.duration ?? 0;
        const resumePos =
          track.info?.isSeekable && !track.info?.isStream
            ? duration > 0
              ? Math.min(rawPos, Math.max(0, duration - 1000))
              : rawPos
            : 0;

        console.warn(
          `[Music] Track stuck in guild ${player.guildId} (${title}) after ${payload.thresholdMs}ms; attempting recovery at ${resumePos}ms (configured timeout ${config.trackStuckTimeoutMs}ms)`
        );
        if (!restoredFromCache) {
          this.onGuildToast(player.guildId, "info", `Stream stalled for "${title}", recovering playback...`);
        }
        this.scheduleTrackRecovery(player, track, resumePos, {
          attempts: restoredFromCache ? 0 : 1,
          suppressNextHistory: true,
        });
        return;
      }

      console.warn(
        `[Music] Track stuck in guild ${player.guildId} (${title}) after ${payload.thresholdMs}ms`
      );
      this.onGuildToast(player.guildId, "error", `Track "${title}" got stuck and was skipped.`);
      this.onStateChange(player.guildId);
    });

    this.manager.on("queueEnd", (player, track, payload) => {
      const queueEndReason =
        payload && "reason" in payload && typeof payload.reason === "string"
          ? payload.reason
          : "unknown";
      console.log(
        `[Music] Queue ended in guild ${player.guildId} (reason=${queueEndReason}, repeat=${this.getRepeatMode(player.guildId)}, autoPaused=${this.autoPausedByEmptyVc.has(player.guildId)})`
      );
      if (isSpecialTrackFlag(track, "isTts") && player.queue.previous.length > 0) {
        for (let i = player.queue.previous.length - 1; i >= 0; i--) {
          if (isSpecialTrackFlag(player.queue.previous[i], "isTts")) {
            player.queue.previous.splice(i, 1);
          }
        }
      }
      const dismissedAt = this.dismissedGuilds.get(player.guildId);
      if (dismissedAt && Date.now() - dismissedAt < 2500) {
        this.clearStuckRecovery(player.guildId, true);
        this.pendingSleepPause.delete(player.guildId);
        player.queue.previous.splice(0, player.queue.previous.length);
        player.queue.current = null;
        player.playing = false;
        player.paused = false;
        void player.queue.utils.save().catch(() => {});
        this.queueNames.delete(player.guildId);
        this.activePlaylistNames.delete(player.guildId);
        this.queueLoopWrapped.delete(player.guildId);
        this.clearEmptyVcTimer(player.guildId);
        this.clearEmptyVcDisconnectTimer(player.guildId);
        this.autoPausedByEmptyVc.delete(player.guildId);
        this.pausedEmptyVcTracks.delete(player.guildId);
        this.scheduleInactivityCheck(player.guildId);
        this.onStateChange(player.guildId);
        this.onControllerEvent("queueEnd", player.guildId);
        return;
      }

      const stuckRecovery = this.stuckRecoveries.get(player.guildId);
      if (stuckRecovery?.recovering && stuckRecovery.execute) {
        void stuckRecovery.execute();
        return;
      }

      const holdQueueForEmptyVc =
        this.autoPausedByEmptyVc.has(player.guildId) &&
        queueEndReason !== "replaced" &&
        queueEndReason !== "stopped";
      const holdQueueForPausedCleanup = Boolean(player.paused) && queueEndReason === "cleanup";
      if ((holdQueueForEmptyVc || holdQueueForPausedCleanup) && track) {
        const duration = track.info?.duration ?? 0;
        const rawPos = Math.max(0, player.position || 0);
        const savedPos = duration > 0 ? Math.min(rawPos, Math.max(0, duration - 1000)) : rawPos;
        if (player.queue.previous[0] === track) {
          player.queue.previous.shift();
        }
        player.queue.current = track as Track;
        player.paused = true;
        player.playing = false;
        this.pausedEmptyVcTracks.set(player.guildId, {
          track,
          position: savedPos,
        });
        console.log(
          `[Music] Held track "${track.info?.title || "Unknown Track"}" in guild ${player.guildId} after QueueEnd (${queueEndReason}) while ${holdQueueForEmptyVc ? "auto-paused for empty VC" : "paused"} (savedPos=${savedPos}ms).`
        );
        void player.queue.utils.save().catch(() => {});
        this.emitStateChange(player.guildId);
        return;
      }

      const activeSleep = this.sleepTimers.get(player.guildId);
      const finishedNaturally = Boolean(
        payload && "reason" in payload && payload.reason === "finished"
      );
      let sleepPauseOnWrap = false;
      if (activeSleep?.mode === "end_of_track") {
        const action = activeSleep.action;
        this.clearSleepTimer(player.guildId);
        if (finishedNaturally && action === "disconnect") {
          this.pendingSleepPause.delete(player.guildId);
          this.onGuildToast(player.guildId, "info", "Sleep timer ended - disconnected from voice.");
          this.onVoiceStatus(player.guildId, "Sleep timer ended - disconnected from voice channel.");
          void player.destroy("Sleep timer ended").catch(() => {});
          return;
        }
        if (finishedNaturally && action === "pause") {
          if (this.getRepeatMode(player.guildId) === "queue") {
            sleepPauseOnWrap = true;
          } else {
            this.onGuildToast(player.guildId, "info", "Sleep timer ended - playback paused.");
            this.onVoiceStatus(player.guildId, "Sleep timer ended - playback paused.");
          }
        }
      }

      if (this.getRepeatMode(player.guildId) === "queue") {
        if (
          track &&
          !this.isAutoplayTrack(track) &&
          !isSpecialTrackFlag(track, "isTts") &&
          !isSpecialTrackFlag(track, "isRadio")
        ) {
          if (player.queue.previous[0]?.info?.identifier !== track.info?.identifier) {
            this.pushPrevious(player, track);
          }
        }
        if (player.queue.previous.length > 0) {
          const firstTrack = player.queue.previous.pop()!;
          const restManual = player.queue.previous
            .splice(0, player.queue.previous.length)
            .reverse();
          for (const item of restManual) {
            this.clearAutoplayFlag(item);
          }
          this.clearAutoplayFlag(firstTrack);
          if (restManual.length > 0) {
            player.queue.tracks.unshift(...restManual);
          }
          if (sleepPauseOnWrap) {
            this.pendingSleepPause.add(player.guildId);
          }
          this.queueLoopWrapped.add(player.guildId);
          void player.play({ clientTrack: firstTrack, paused: false }).catch(() => {});
          void player.queue.utils.save().catch(() => {});
          this.onStateChange(player.guildId);
          return;
        }
      }

      this.pendingSleepPause.delete(player.guildId);
      this.queueNames.delete(player.guildId);
      this.activePlaylistNames.delete(player.guildId);
      this.queueLoopWrapped.delete(player.guildId);
      this.clearEmptyVcTimer(player.guildId);
      this.clearEmptyVcDisconnectTimer(player.guildId);
      this.autoPausedByEmptyVc.delete(player.guildId);
      this.pausedEmptyVcTracks.delete(player.guildId);
      this.scheduleInactivityCheck(player.guildId);
      this.onStateChange(player.guildId);
      this.onControllerEvent("queueEnd", player.guildId);
    });

    this.manager.on("playerSocketClosed", (player, payload) => {
      console.warn(
        `[Lavalink] Voice WebSocket closed in guild ${player.guildId} (code=${payload.code}, byRemote=${payload.byRemote}, reason=${payload.reason || "none"})`
      );
    });

    this.manager.on("playerPaused", (player) => {
      this.emitStateChange(player.guildId);
    });

    this.manager.on("playerResumed", (player) => {
      this.emitStateChange(player.guildId);
    });

    this.manager.on("playerClientUpdate", (_oldJson, player) => {
      this.emitStateChange(player.guildId);
    });

    this.manager.on("playerUpdate", (_oldJson, player) => {
      const now = Date.now();
      const recent = this.recentSeeks.get(player.guildId);
      if (recent) {
        const elapsed = now - recent.at;
        if (elapsed < 2500) {
          const expected = player.paused ? recent.target : recent.target + elapsed;
          const actual = typeof player.position === "number" ? player.position : 0;
          if (Math.abs(actual - expected) > 2000) {
            return;
          }
          this.recentSeeks.delete(player.guildId);
        } else {
          this.recentSeeks.delete(player.guildId);
        }
      }

      const last = this.lastPositionBroadcast.get(player.guildId);
      if (last === undefined || now - last >= 4000) {
        this.lastPositionBroadcast.set(player.guildId, now);
        const pos = this.getEffectivePosition(player.guildId, player);
        this.onPositionSync(
          player.guildId,
          pos,
          Boolean(player.playing),
          Boolean(player.paused)
        );
      }
    });

    this.manager.on("SegmentsLoaded", (_player, _track, _payload) => {
      // Segments are tracked server-side by the SponsorBlock plugin; toasts emit on SegmentSkipped.
    });

    this.manager.on("SegmentSkipped", (player, _track, payload) => {
      const category = payload?.segment?.category?.replace(/_/g, " ") || "segment";
      this.onGuildToast(player.guildId, "info", `SponsorBlock skipped ${category}.`);
    });

    this.manager.on("ChaptersLoaded", (player, _track, payload) => {
      const chapters: TrackChapterDTO[] = (payload?.chapters ?? []).map((c) => ({
        name: c.name,
        start: c.start,
        end: c.end,
        duration: c.duration,
      }));
      this.guildChapters.set(player.guildId, chapters);
      this.guildCurrentChapter.set(player.guildId, chapters[0] ?? null);
      this.onStateChange(player.guildId);
    });

    this.manager.on("ChapterStarted", (player, _track, payload) => {
      if (!payload?.chapter) return;
      const chapter: TrackChapterDTO = {
        name: payload.chapter.name,
        start: payload.chapter.start,
        end: payload.chapter.end,
        duration: payload.chapter.duration,
      };
      this.guildCurrentChapter.set(player.guildId, chapter);
      this.onStateChange(player.guildId);
    });
  }

  async syncSponsorBlockForGuild(guildId: string, force = false): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player || !player.node?.connected) return;
    const settings = this.db.getGuildSettings(guildId);
    const segments = settings.sponsorBlockSegments ?? [];
    const active = Boolean(settings.sponsorBlockEnabled) && segments.length > 0;
    const sig = active ? `on:${segments.join(",")}` : "off";

    if (!force && this.sponsorBlockSynced.get(guildId) === sig) {
      return;
    }

    try {
      if (active) {
        if (typeof player.setSponsorBlock === "function") {
          await player.setSponsorBlock(segments);
        }
      } else if (force || this.sponsorBlockSynced.get(guildId)?.startsWith("on:")) {
        if (typeof player.deleteSponsorBlock === "function") {
          await player.deleteSponsorBlock();
        }
      }
      this.sponsorBlockSynced.set(guildId, sig);
    } catch {
      // External Lavalink nodes may not have sponsorblock-plugin installed
    }
  }

  async init(clientId: string, username?: string): Promise<void> {
    if (this.manager.initiated) return;
    await this.manager.init({ id: clientId, username: username || "Cadence" });
  }

  isLavalinkConnected(): boolean {
    for (const node of this.manager.nodeManager.nodes.values()) {
      if (node.connected) return true;
    }
    return false;
  }

  private getConnectedNode(): LavalinkNode {
    const leastUsed = this.manager.nodeManager.leastUsedNodes();
    const connected = leastUsed.find((n) => n.connected);
    if (connected) return connected;

    for (const node of this.manager.nodeManager.nodes.values()) {
      if (node.connected) return node;
    }
    throw new Error("Audio engine (Lavalink) is not connected yet.");
  }

  getPlayer(guildId: string): Player | undefined {
    return this.manager.getPlayer(guildId);
  }

  async ensurePlayer(
    guildId: string,
    voiceChannelId: string,
    textChannelId?: string
  ): Promise<Player> {
    const existing = this.manager.getPlayer(guildId);
    if (existing) {
      if (!existing.connected) {
        await existing.connect();
        void Promise.resolve(
          this.onVoiceConnected(guildId, existing.voiceChannelId || voiceChannelId)
        ).catch(() => {});
        void this.syncSponsorBlockForGuild(guildId).catch(() => {});
      }
      existing.textChannelId = textChannelId || existing.textChannelId || voiceChannelId;
      return existing;
    }

    const settings = this.db.getGuildSettings(guildId);
    const initialLavalinkVol = uiVolumeToLavalink(settings.defaultVolume);
    this.uiVolumes.set(guildId, settings.defaultVolume);
    this.lastSentLavalinkVolume.set(guildId, initialLavalinkVol);
    const player = this.manager.createPlayer({
      guildId,
      voiceChannelId,
      textChannelId: textChannelId || voiceChannelId,
      selfDeaf: true,
      selfMute: false,
      volume: initialLavalinkVol,
      instaUpdateFiltersFix: true,
    });

    if (!player.connected) {
      await player.connect();
      void Promise.resolve(
        this.onVoiceConnected(guildId, player.voiceChannelId || voiceChannelId)
      ).catch(() => {});
    }
    void this.syncSponsorBlockForGuild(guildId).catch(() => {});
    return player;
  }

  async connectOnly(
    guildId: string,
    voiceChannelId: string,
    textChannelId?: string
  ): Promise<void> {
    await this.ensurePlayer(guildId, voiceChannelId, textChannelId);
    this.emitStateChange(guildId);
  }

  async search(
    query: string,
    source: SearchSource,
    requester?: RequesterInfo,
    guildId?: string
  ): Promise<{ tracks: TrackDTO[]; playlistName: string | null }> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { tracks: [], playlistName: null };
    }

    const node = this.getConnectedNode();
    const resolvedSource: SearchPlatform | undefined =
      isUrl(trimmed) || source === "auto"
        ? isUrl(trimmed)
          ? undefined
          : (config.defaultSearchSource as SearchPlatform)
        : (source as SearchPlatform);

    let result;
    try {
      result = await node.search(
        resolvedSource ? { query: trimmed, source: resolvedSource } : { query: trimmed },
        requester
      );
    } catch (error) {
      if (!isUrl(trimmed) && resolvedSource && resolvedSource !== "ytmsearch") {
        result = await node.search({ query: trimmed, source: "ytmsearch" }, requester);
      } else if (
        isUrl(trimmed) &&
        error instanceof Error &&
        (error.name === "TimeoutError" ||
          error.name === "AbortError" ||
          /timed out/i.test(error.message))
      ) {
        console.warn(`[Music] Lavalink URL search timed out after 60s for ${trimmed}`);
        throw new Error(
          "Playlist or URL lookup timed out after 60s. The source may be slow or rate-limited - please try again."
        );
      } else {
        throw error;
      }
    }

    if (
      !isUrl(trimmed) &&
      resolvedSource &&
      resolvedSource !== "ytmsearch" &&
      (result.loadType === "error" || result.loadType === "empty" || result.tracks.length === 0)
    ) {
      try {
        const fallback = await node.search({ query: trimmed, source: "ytmsearch" }, requester);
        if (fallback.loadType !== "error" && fallback.tracks.length > 0) {
          result = fallback;
        }
      } catch {
        // Keep original result if fallback also fails
      }
    }

    if (result.loadType === "error") {
      throw new Error(result.exception?.message || "Failed to load tracks from audio source.");
    }

    let tracks = result.tracks.map((track) => {
      const dto = trackToDTO(track);
      if (requester) dto.requester = requester;
      return dto;
    });

    // When configured, hide Official Video / Music Video entries for YouTube Music searches
    if (
      guildId &&
      !isUrl(trimmed) &&
      resolvedSource === "ytmsearch" &&
      this.db.getGuildSettings(guildId).ytmHideMusicVideos
    ) {
      const audioOnly = tracks.filter((t) => !isOfficialMusicVideoTitle(t.title));
      if (audioOnly.length > 0) {
        tracks = audioOnly;
      }
    }

    return {
      tracks,
      playlistName: result.loadType === "playlist" ? result.playlist?.name ?? null : null,
    };
  }

  private dtoToLavalinkTrack(dto: TrackDTO, requester?: RequesterInfo): Track | UnresolvedTrack {
    if (dto.encoded) {
      return this.manager.utils.buildTrack(
        {
          encoded: dto.encoded,
          info: {
            identifier: dto.identifier,
            title: dto.title,
            author: dto.author,
            length: dto.duration,
            artworkUrl: dto.artworkUrl,
            uri: dto.uri || "",
            sourceName: dto.sourceName as Track["info"]["sourceName"],
            isSeekable: !dto.isStream,
            isStream: dto.isStream,
            isrc: null,
          },
          pluginInfo: {},
        },
        requester
      );
    }

    return this.manager.utils.buildUnresolvedTrack(
      {
        title: dto.title,
        author: dto.author,
        uri: dto.uri ?? undefined,
        identifier: dto.identifier || undefined,
        duration: dto.duration,
        artworkUrl: dto.artworkUrl,
      },
      requester
    );
  }

  private pushPrevious(
    player: Player,
    track: Track | UnresolvedTrack | null | undefined
  ): void {
    if (!track) return;
    player.queue.previous.unshift(track as Track);
  }

  private async fetchRelatedLavalinkTracks(
    seedTrack: Pick<TrackDTO, "identifier" | "title" | "author" | "sourceName" | "uri">,
    requester?: RequesterInfo,
    limit = 20
  ): Promise<(Track | UnresolvedTrack)[]> {
    const node = this.getConnectedNode();
    const candidatePool: (Track | UnresolvedTrack)[] = [];

    const looksLikeYouTube =
      YOUTUBE_ID_REGEX.test(seedTrack.identifier) &&
      (seedTrack.sourceName === "youtube" ||
        Boolean(seedTrack.uri?.includes("youtube")) ||
        Boolean(seedTrack.uri?.includes("youtu.be")));

    if (looksLikeYouTube) {
      try {
        const mixUrl = `https://www.youtube.com/watch?v=${seedTrack.identifier}&list=RD${seedTrack.identifier}`;
        const mixResult = await node.search({ query: mixUrl }, requester);
        if (mixResult.loadType !== "error") {
          candidatePool.push(...mixResult.tracks);
        }
      } catch (error) {
        console.warn(`[Mix] YouTube RD mix lookup failed for ${seedTrack.identifier}:`, error);
      }
    }

    const nonSeedFromMix = candidatePool.filter(
      (t) => !t.info.isStream && t.info.identifier !== seedTrack.identifier
    );
    if (nonSeedFromMix.length < 2) {
      try {
        const fallbackQuery = `${seedTrack.author} ${seedTrack.title}`.trim() || seedTrack.title;
        if (fallbackQuery) {
          const searchResult = await node.search(
            { query: fallbackQuery, source: "ytmsearch" },
            requester
          );
          if (searchResult.loadType !== "error" && searchResult.tracks.length > 0) {
            if (!looksLikeYouTube) {
              const ytMatch = searchResult.tracks.find((t) =>
                YOUTUBE_ID_REGEX.test(t.info.identifier || "")
              );
              if (ytMatch?.info.identifier) {
                try {
                  const mixUrl = `https://www.youtube.com/watch?v=${ytMatch.info.identifier}&list=RD${ytMatch.info.identifier}`;
                  const mixResult = await node.search({ query: mixUrl }, requester);
                  if (mixResult.loadType !== "error") {
                    candidatePool.push(...mixResult.tracks);
                  }
                } catch {
                  // Continue with ytmsearch tracks if RD mix lookup fails
                }
              }
            }
            candidatePool.push(...searchResult.tracks);
          }
        }
      } catch (error) {
        console.warn(`[Mix] Fallback ytmsearch failed for ${seedTrack.title}:`, error);
      }
    }

    const seenIds = new Set<string>(seedTrack.identifier ? [seedTrack.identifier] : []);
    const related: (Track | UnresolvedTrack)[] = [];
    for (const candidate of candidatePool) {
      if (candidate.info.isStream) continue;
      const cid = candidate.info.identifier;
      if (cid && seenIds.has(cid)) continue;
      if (cid) seenIds.add(cid);
      related.push(candidate);
      if (related.length >= limit) break;
    }

    return related;
  }

  async getRelatedTracks(
    seedTrack: Pick<TrackDTO, "identifier" | "title" | "author" | "sourceName" | "uri">,
    requester?: RequesterInfo,
    limit = 20
  ): Promise<TrackDTO[]> {
    const rawTracks = await this.fetchRelatedLavalinkTracks(seedTrack, requester, limit);
    return rawTracks.map((t) => trackToDTO(t));
  }

  async getArtistProfile(
    artistName: string,
    requester?: RequesterInfo,
    options?: {
      sort?: ArtistSortMode;
      source?: SearchSource;
      trackId?: string;
      trackUri?: string;
      trackAuthor?: string;
      channelUrl?: string;
      browseId?: string;
    }
  ): Promise<ArtistProfileDTO> {
    const cleanName = cleanArtistTag(artistName);
    if (!cleanName) {
      throw new Error("Artist name is required.");
    }

    const sort: ArtistSortMode = options?.sort === "recent" ? "recent" : "popular";
    const source: SearchSource = options?.source ?? "auto";
    const currentYear = new Date().getFullYear();

    // 1. Resolve the ACTUAL Artist Page / YouTube Channel entity (never plain video search)
    if (source === "auto" || source === "ytsearch" || source === "ytmsearch") {
      let ytmBrowseId =
        options?.browseId && /^UC[A-Za-z0-9_-]{18,32}$/.test(options.browseId)
          ? options.browseId
          : null;
      let targetChannelUrl = normalizeYouTubeChannelUrl(options?.channelUrl);
      const needle = cleanName.toLowerCase().trim();

      // 1a. If opened from a song, read the exact artist/channel linked to that video directly
      if (!ytmBrowseId && !targetChannelUrl) {
        const videoId = extractYouTubeVideoId(options?.trackId, options?.trackUri);
        if (videoId) {
          const [ytmArtists, ytChannel] = await Promise.all([
            resolveYouTubeMusicTrackArtists(videoId),
            resolveYouTubeVideoChannel(videoId),
          ]);

          if (ytmArtists.length > 0) {
            const exactRef = ytmArtists.find(
              (a) => cleanArtistTag(a.name).toLowerCase().trim() === needle
            );
            if (exactRef) {
              ytmBrowseId = exactRef.browseId;
            } else if (
              ytmArtists.length === 1 &&
              (!options?.trackAuthor ||
                (splitArtists(options.trackAuthor).length <= 1 &&
                  cleanArtistTag(options.trackAuthor).toLowerCase().trim() === needle))
            ) {
              ytmBrowseId = ytmArtists[0].browseId;
            }
          }

          if (
            ytChannel &&
            shouldUseTrackChannelForArtist({
              requestedArtist: cleanName,
              trackAuthor: options?.trackAuthor,
              channelAuthorName: ytChannel.authorName,
              channelUrl: ytChannel.channelUrl,
            })
          ) {
            targetChannelUrl = ytChannel.channelUrl;
          }
        }
      }

      // 1b. If opened without a seed track (e.g. Wrapped or a collaborator without a direct link),
      //     resolve the canonical Artist entity on YouTube Music first (avoiding fan channels)
      if (!ytmBrowseId) {
        const artistEntity = await searchYouTubeMusicArtist(cleanName);
        if (artistEntity) {
          ytmBrowseId = artistEntity.browseId;
        }
      }

      // Preload the YTM Artist page once so we can reuse its metadata, releases, related artists,
      // and discover the real YouTube @handle channel from its official Videos shelf when needed.
      const ytmPage = ytmBrowseId
        ? await fetchYtmArtistPageRaw(ytmBrowseId, cleanName, requester)
        : null;

      if (!targetChannelUrl && ytmPage?.inlineVideos[0]?.identifier) {
        const discovered = await resolveYouTubeVideoChannel(ytmPage.inlineVideos[0].identifier);
        if (
          discovered?.channelUrl &&
          shouldUseTrackChannelForArtist({
            requestedArtist: cleanName,
            channelAuthorName: discovered.authorName,
            channelUrl: discovered.channelUrl,
          })
        ) {
          targetChannelUrl = discovered.channelUrl;
        }
      }

      if (!targetChannelUrl && source === "ytsearch") {
        targetChannelUrl =
          (await searchYouTubeChannel(cleanName)) ??
          (ytmBrowseId ? `https://www.youtube.com/channel/${ytmBrowseId}` : null);
      }

      // 1c. Fetch the actual Channel / Artist Page honoring both sort (popular|recent) and source
      if (source === "ytsearch") {
        const urlToLoad =
          targetChannelUrl ??
          (ytmBrowseId ? `https://www.youtube.com/channel/${ytmBrowseId}` : null);
        if (urlToLoad) {
          const channelProfile = await fetchYouTubeChannelProfile(
            urlToLoad,
            cleanName,
            sort,
            source,
            requester
          );
          if (channelProfile && channelProfile.topSongs.length > 0) {
            return {
              ...channelProfile,
              browseId: ytmBrowseId ?? channelProfile.browseId ?? null,
              subtitle: ytmPage?.subtitle ?? channelProfile.subtitle ?? null,
              relatedArtists: ytmPage?.relatedArtists ?? [],
            };
          }
        }
        if (ytmBrowseId && ytmPage) {
          const fallbackYtm = await fetchYouTubeMusicArtistProfile(
            ytmBrowseId,
            cleanName,
            sort,
            "auto",
            requester,
            { channelUrl: targetChannelUrl },
            ytmPage
          );
          if (fallbackYtm && fallbackYtm.topSongs.length > 0) {
            return { ...fallbackYtm, source: "ytsearch" };
          }
        }
      } else if (source === "ytmsearch") {
        if (ytmBrowseId) {
          const ytmProfile = await fetchYouTubeMusicArtistProfile(
            ytmBrowseId,
            cleanName,
            sort,
            source,
            requester,
            { channelUrl: targetChannelUrl },
            ytmPage
          );
          if (ytmProfile && ytmProfile.topSongs.length > 0) {
            return ytmProfile;
          }
        }
        if (targetChannelUrl) {
          const channelProfile = await fetchYouTubeChannelProfile(
            targetChannelUrl,
            cleanName,
            sort,
            source,
            requester
          );
          if (channelProfile && channelProfile.topSongs.length > 0) {
            return channelProfile;
          }
        }
      } else {
        // source === "auto"
        if (sort === "recent") {
          if (targetChannelUrl) {
            const channelProfile = await fetchYouTubeChannelProfile(
              targetChannelUrl,
              cleanName,
              "recent",
              "auto",
              requester
            );
            if (channelProfile && channelProfile.topSongs.length > 0) {
              return {
                ...channelProfile,
                browseId: ytmBrowseId ?? channelProfile.browseId ?? null,
                subtitle: ytmPage?.subtitle ?? channelProfile.subtitle ?? null,
                relatedArtists: ytmPage?.relatedArtists ?? [],
              };
            }
          }
          if (ytmBrowseId) {
            const ytmRecent = await fetchYouTubeMusicArtistProfile(
              ytmBrowseId,
              cleanName,
              "recent",
              "auto",
              requester,
              { channelUrl: targetChannelUrl },
              ytmPage
            );
            if (ytmRecent && ytmRecent.topSongs.length > 0) {
              return ytmRecent;
            }
          }
        } else {
          if (ytmBrowseId) {
            const ytmPopular = await fetchYouTubeMusicArtistProfile(
              ytmBrowseId,
              cleanName,
              "popular",
              "auto",
              requester,
              { channelUrl: targetChannelUrl },
              ytmPage
            );
            if (ytmPopular && ytmPopular.topSongs.length > 0) {
              return ytmPopular;
            }
          }
          if (targetChannelUrl) {
            const channelProfile = await fetchYouTubeChannelProfile(
              targetChannelUrl,
              cleanName,
              "popular",
              "auto",
              requester
            );
            if (channelProfile && channelProfile.topSongs.length > 0) {
              return channelProfile;
            }
          }
        }
      }
    }

    // 2. External non-YouTube providers (Spotify / SoundCloud / Deezer) or offline fallback
    const node = this.getConnectedNode();
    const effectivePlatform: SearchPlatform =
      source === "auto" ? "ytmsearch" : (source as SearchPlatform);
    const searchSpecs: { query: string; source: SearchPlatform }[] =
      sort === "recent"
        ? [
            { query: `${cleanName} ${currentYear}`, source: effectivePlatform },
            { query: cleanName, source: effectivePlatform },
          ]
        : [
            { query: cleanName, source: effectivePlatform },
            { query: `${cleanName} top songs`, source: effectivePlatform },
          ];

    const searches = await Promise.allSettled(
      searchSpecs.map((spec) => node.search(spec, requester))
    );

    const normalizeTitleKey = (title: string, duration: number) => {
      const stripped = title
        .replace(/\(.*?\)|\[.*?\]/g, "")
        .replace(/[^a-z0-9]+/gi, " ")
        .trim()
        .toLowerCase();
      if (!stripped || duration <= 0) return "";
      return `${stripped}:${Math.round(duration / 3000)}`;
    };

    const needle = cleanName.toLowerCase().trim();
    const matchesAuthorOnly = (dto: Pick<TrackDTO, "author">) => {
      const authorClean = cleanArtistTag(dto.author || "").toLowerCase().trim();
      if (authorClean === needle) return true;
      return splitArtists(dto.author || "")
        .map((p) => cleanArtistTag(p).toLowerCase().trim())
        .includes(needle);
    };

    const exactMatches: TrackDTO[] = [];
    const fallbackTracks: TrackDTO[] = [];
    const seenIds = new Set<string>();
    const seenTitleDur = new Set<string>();

    for (const outcome of searches) {
      if (outcome.status !== "fulfilled" || outcome.value.loadType === "error") continue;
      for (const rawTrack of outcome.value.tracks) {
        if (rawTrack.info.isStream) continue;
        const dto = trackToDTO(rawTrack);
        if (seenIds.has(dto.identifier)) continue;
        seenIds.add(dto.identifier);

        const titleDurKey = normalizeTitleKey(dto.title, dto.duration);
        if (titleDurKey && seenTitleDur.has(titleDurKey)) continue;
        if (titleDurKey) seenTitleDur.add(titleDurKey);

        if (matchesAuthorOnly(dto)) {
          exactMatches.push(dto);
        } else {
          fallbackTracks.push(dto);
        }
      }
    }

    const topSongs =
      exactMatches.length > 0 ? exactMatches.slice(0, 60) : fallbackTracks.slice(0, 60);
    const usedIds = new Set(topSongs.map((t) => t.identifier));
    const relatedTracks = fallbackTracks
      .filter((t) => !usedIds.has(t.identifier))
      .slice(0, 18);

    return {
      name: cleanName,
      artworkUrl: topSongs[0]?.artworkUrl ?? null,
      trackCount: topSongs.length,
      topSongs,
      relatedTracks,
      sort,
      source,
    };
  }

  async enqueue(
    guildId: string,
    voiceChannelId: string,
    dtos: TrackDTO[],
    mode: EnqueueMode,
    requester: RequesterInfo,
    textChannelId?: string,
    options?: {
      skipAutoplayPopulate?: boolean;
      previousTracks?: TrackDTO[];
      queueName?: string;
    }
  ): Promise<{ added: number; playingNow: TrackDTO | null }> {
    if (dtos.length === 0) {
      return { added: 0, playingNow: null };
    }

    const settings = this.db.getGuildSettings(guildId);
    const player = await this.ensurePlayer(guildId, voiceChannelId, textChannelId);
    this.clearInactivityTimer(guildId);
    this.clearEmptyVcTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);
    this.queueLoopWrapped.delete(guildId);
    const wasIdle = !player.playing && !player.paused && !player.queue.current;

    let filtered = dtos;

    // Enforce Song Blacklist & Max Track Duration Guard
    const blacklist = settings.blacklistedTerms ?? [];
    const maxDurMs =
      settings.maxTrackDurationMinutes > 0 ? settings.maxTrackDurationMinutes * 60_000 : 0;
    if (blacklist.length > 0 || maxDurMs > 0) {
      let blockedByBlacklist = 0;
      let blockedByDuration = 0;
      let firstBlockedTerm: string | null = null;
      const guarded = filtered.filter((t) => {
        const hit = matchesTrackBlacklist(t, blacklist);
        if (hit) {
          blockedByBlacklist += 1;
          if (!firstBlockedTerm) firstBlockedTerm = hit;
          return false;
        }
        if (maxDurMs > 0 && !t.isStream && t.duration > maxDurMs) {
          blockedByDuration += 1;
          return false;
        }
        return true;
      });
      if (guarded.length === 0) {
        if (blockedByBlacklist > 0) {
          throw new Error(
            `Track blocked by server blacklist (${firstBlockedTerm ? `"${firstBlockedTerm}"` : "restricted"}).`
          );
        }
        throw new Error(
          `Track exceeds the server max duration limit of ${settings.maxTrackDurationMinutes} minute${settings.maxTrackDurationMinutes === 1 ? "" : "s"}.`
        );
      }
      if (blockedByBlacklist > 0 || blockedByDuration > 0) {
        const reasons: string[] = [];
        if (blockedByBlacklist > 0) reasons.push(`${blockedByBlacklist} blacklisted`);
        if (blockedByDuration > 0)
          reasons.push(`${blockedByDuration} over ${settings.maxTrackDurationMinutes}m limit`);
        this.onGuildToast(guildId, "info", `Skipped ${reasons.join(" and ")} track(s).`);
      }
      filtered = guarded;
    }

    if (!settings.allowDuplicates && (mode === "end" || mode === "next")) {
      const existingIds = new Set<string>();
      if (player.queue.current) {
        existingIds.add(player.queue.current.info.identifier);
      }
      for (const item of player.queue.tracks) {
        if (this.isAutoplayTrack(item)) continue;
        if (item.info.identifier) {
          existingIds.add(item.info.identifier);
        }
      }
      filtered = filtered.filter((t) => {
        if (existingIds.has(t.identifier)) return false;
        existingIds.add(t.identifier);
        return true;
      });
    }

    if (filtered.length === 0) {
      throw new Error("Duplicate tracks are disabled on this server.");
    }

    // Enforce per-user queued track limit for non-privileged users when configured
    if (
      settings.maxTracksPerUser > 0 &&
      (mode === "end" || mode === "next") &&
      !this.isPrivileged(guildId, requester.id)
    ) {
      const existingByUser = player.queue.tracks.filter(
        (item) => !this.isAutoplayTrack(item) && (item.requester as RequesterInfo | undefined)?.id === requester.id
      ).length;
      const remainingSlots = Math.max(0, settings.maxTracksPerUser - existingByUser);
      if (remainingSlots <= 0) {
        throw new Error(
          `You already have ${existingByUser}/${settings.maxTracksPerUser} tracks queued. Wait for one to finish before adding more.`
        );
      }
      if (filtered.length > remainingSlots) {
        filtered = filtered.slice(0, remainingSlots);
      }
    }

    const requestedName = options?.queueName?.trim();
    if (mode === "replace" || mode === "now" || wasIdle || !this.queueNames.has(guildId)) {
      this.queueNames.set(guildId, requestedName || filtered[0].title);
    }
    if (requestedName && filtered.length > 1) {
      this.activePlaylistNames.set(guildId, requestedName);
    } else if (mode === "replace" || wasIdle) {
      this.activePlaylistNames.delete(guildId);
    }

    const tracks = filtered.map((dto) => this.dtoToLavalinkTrack(dto, requester));

    if (mode !== "replace") {
      const addedIds = new Set(filtered.map((t) => t.identifier).filter(Boolean));
      for (let i = player.queue.tracks.length - 1; i >= 0; i--) {
        const existing = player.queue.tracks[i];
        if (
          this.isAutoplayTrack(existing) &&
          existing.info.identifier &&
          addedIds.has(existing.info.identifier)
        ) {
          await player.queue.splice(i, 1);
        }
      }
    }

    if (mode === "replace") {
      this.clearStuckRecovery(guildId, true);
      if (player.queue.tracks.length > 0) {
        await player.queue.splice(0, player.queue.tracks.length);
      }
      player.queue.previous.splice(0, player.queue.previous.length);
      if (options?.previousTracks && options.previousTracks.length > 0) {
        const seededPrev = options.previousTracks.slice(-25);
        for (const prevDto of seededPrev) {
          this.pushPrevious(player, this.dtoToLavalinkTrack(prevDto, requester));
        }
      }
      if (tracks.length > 1) {
        await player.queue.add(tracks.slice(1));
      }
      await player.play({ clientTrack: tracks[0], paused: false });
      await player.queue.utils.save();
    } else if (mode === "now") {
      this.clearStuckRecovery(guildId, true);
      if (player.queue.current) {
        this.pushPrevious(player, player.queue.current);
      }
      if (tracks.length > 1) {
        await player.queue.add(tracks.slice(1), 0);
      }
      await player.play({ clientTrack: tracks[0], paused: false });
      await player.queue.utils.save();
    } else if (mode === "next") {
      await player.queue.add(tracks, 0);
      if (!player.playing && !player.paused && !player.queue.current) {
        await player.play();
      }
    } else {
      const firstAutoIdx = player.queue.tracks.findIndex((t) => this.isAutoplayTrack(t));
      if (firstAutoIdx >= 0) {
        await player.queue.add(tracks, firstAutoIdx);
      } else {
        await player.queue.add(tracks);
      }
      if (settings.fairQueue && player.queue.tracks.length > 2) {
        const reordered = interleaveFairQueue(
          player.queue.tracks,
          (t) => ((t.requester as RequesterInfo | undefined)?.id ?? ""),
          (t) => this.isAutoplayTrack(t)
        );
        player.queue.tracks.splice(0, player.queue.tracks.length, ...reordered);
        await player.queue.utils.save().catch(() => {});
      }
      if (!player.playing && !player.paused && !player.queue.current) {
        await player.play();
      }
    }

    if (!options?.skipAutoplayPopulate && this.isAutoplayEnabled(guildId)) {
      if (mode === "now" || mode === "replace") {
        void this.populateAutoplayQueue(guildId, mode === "replace", requester.id);
      } else {
        const remainingAuto = player.queue.tracks.filter((t) => this.isAutoplayTrack(t)).length;
        if (remainingAuto < 4) {
          void this.populateAutoplayQueue(guildId, false, requester.id);
        }
      }
    }

    this.emitStateChange(guildId);
    return {
      added: tracks.length,
      playingNow: player.queue.current ? trackToDTO(player.queue.current) : filtered[0] ?? null,
    };
  }

  async startMix(
    guildId: string,
    voiceChannelId: string,
    seedTrack: TrackDTO,
    requester: RequesterInfo,
    textChannelId?: string
  ): Promise<{ added: number }> {
    this.autoplayOverrides.set(guildId, true);
    this.autoplayMoods.set(guildId, "all");
    this.invalidateAutoplay(guildId);
    await this.enqueue(guildId, voiceChannelId, [seedTrack], "replace", requester, textChannelId, {
      skipAutoplayPopulate: true,
      queueName: `${seedTrack.title} Mix`,
    });

    const player = this.getPlayer(guildId);
    if (!player) {
      return { added: 0 };
    }

    const excludedIds = new Set<string>([seedTrack.identifier]);
    for (const t of player.queue.tracks) {
      if (t.info.identifier) excludedIds.add(t.info.identifier);
    }

    const listeners = this.getVoiceListenerIds(guildId, requester.id);
    const related = await this.getAutoplayCandidates(
      seedTrack,
      "all",
      excludedIds,
      requester,
      10,
      listeners
    );
    const filteredRelated = this.filterAutoplayCandidates(guildId, related);
    if (filteredRelated.length > 0) {
      await player.queue.add(filteredRelated);
      await player.queue.utils.save();
    }

    this.emitStateChange(guildId);
    return { added: filteredRelated.length };
  }

  async playTrack(
    guildId: string,
    index: number,
    autoplayClickBehavior: AutoplayClickBehavior = "play_now_here"
  ): Promise<"played" | "queued_next" | "queued_end"> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    if (index < 0 || index >= player.queue.tracks.length) {
      throw new Error("Selected track is out of range.");
    }

    const target = player.queue.tracks[index];
    const wasAutoplay = this.isAutoplayTrack(target);
    this.clearAutoplayFlag(target);

    if (wasAutoplay) {
      if (autoplayClickBehavior === "queue_next") {
        await player.queue.splice(index, 1);
        await player.queue.add(target, 0);
        await player.queue.utils.save();
        this.emitStateChange(guildId);
        return "queued_next";
      }

      if (autoplayClickBehavior === "queue_end") {
        await player.queue.splice(index, 1);
        const firstAutoIdx = player.queue.tracks.findIndex((t) => this.isAutoplayTrack(t));
        if (firstAutoIdx >= 0) {
          await player.queue.add(target, firstAutoIdx);
        } else {
          await player.queue.add(target);
        }
        await player.queue.utils.save();
        this.emitStateChange(guildId);
        return "queued_end";
      }

      this.pushPrevious(player, player.queue.current);
      if (autoplayClickBehavior === "play_now_end") {
        const manualTracks = player.queue.tracks.filter((t) => !this.isAutoplayTrack(t));
        for (const m of manualTracks) {
          this.pushPrevious(player, m);
        }
        const remainingAuto = player.queue.tracks.filter(
          (t, i) => i !== index && this.isAutoplayTrack(t)
        );
        await player.queue.splice(0, player.queue.tracks.length);
        if (remainingAuto.length > 0) {
          await player.queue.add(remainingAuto);
        }
      } else {
        await player.queue.splice(index, 1);
      }
    } else {
      this.pushPrevious(player, player.queue.current);
      for (let i = 0; i < index; i++) {
        this.pushPrevious(player, player.queue.tracks[i]);
      }
      await player.queue.splice(0, index + 1);
    }

    await player.play({ clientTrack: target, paused: false });
    await player.queue.utils.save();
    this.clearEmptyVcTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);
    this.queueLoopWrapped.delete(guildId);

    if (this.isAutoplayEnabled(guildId)) {
      const remainingAuto = player.queue.tracks.filter((t) => this.isAutoplayTrack(t)).length;
      if (remainingAuto < 4) {
        void this.populateAutoplayQueue(guildId, false);
      }
    }

    this.emitStateChange(guildId);
    return "played";
  }

  async playPrevious(guildId: string, previousIndex: number): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    if (previousIndex < 0 || previousIndex >= player.queue.previous.length) {
      throw new Error("No previous track at that position.");
    }

    const target = player.queue.previous[previousIndex];
    this.clearAutoplayFlag(target);
    const skippedBack = player.queue.previous.slice(0, previousIndex).reverse();
    const toRequeue: (Track | UnresolvedTrack)[] = [...skippedBack];
    if (player.queue.current) {
      toRequeue.push(player.queue.current);
    }
    for (const item of toRequeue) {
      this.clearAutoplayFlag(item);
    }

    player.queue.previous.splice(0, previousIndex + 1);
    if (toRequeue.length > 0) {
      await player.queue.add(toRequeue, 0);
    }

    await player.play({ clientTrack: target, paused: false });
    await player.queue.utils.save();
    this.clearEmptyVcTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);
    this.queueLoopWrapped.delete(guildId);
    this.emitStateChange(guildId);
  }

  async togglePause(guildId: string): Promise<boolean> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");

    const heldTrack = this.pausedEmptyVcTracks.get(guildId);
    this.clearEmptyVcTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);

    if (player.paused) {
      if (heldTrack) {
        await player.play({
          clientTrack: heldTrack.track,
          position:
            heldTrack.position > 0 &&
            heldTrack.track.info?.isSeekable &&
            !heldTrack.track.info?.isStream
              ? heldTrack.position
              : undefined,
          paused: false,
          noReplace: false,
        });
      } else {
        await player.resume();
      }
    } else {
      await player.pause();
    }
    this.emitStateChange(guildId);
    return player.paused;
  }

  async setPause(guildId: string, paused: boolean): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");

    const heldTrack = this.pausedEmptyVcTracks.get(guildId);
    this.clearEmptyVcTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);

    if (paused && !player.paused) {
      await player.pause();
    } else if (!paused && player.paused) {
      if (heldTrack) {
        await player.play({
          clientTrack: heldTrack.track,
          position:
            heldTrack.position > 0 &&
            heldTrack.track.info?.isSeekable &&
            !heldTrack.track.info?.isStream
              ? heldTrack.position
              : undefined,
          paused: false,
          noReplace: false,
        });
      } else {
        await player.resume();
      }
    }
    this.emitStateChange(guildId);
  }

  async skip(guildId: string, amount = 1): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");

    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);

    const firstAutoIdx = player.queue.tracks.findIndex((t) => this.isAutoplayTrack(t));
    const manualLen = firstAutoIdx === -1 ? player.queue.tracks.length : firstAutoIdx;

    if (this.getRepeatMode(guildId) === "queue" && amount > manualLen) {
      // In Queue Loop mode, wrapping past the last manual track loops back to the start
      // of the manual queue and completely ignores Autoplay suggestions.
      if (player.queue.previous.length > 0) {
        this.queueLoopWrapped.add(guildId);
        await this.playPrevious(guildId, player.queue.previous.length - 1);
        this.queueLoopWrapped.add(guildId);
        return;
      }
      if (player.queue.current) {
        this.queueLoopWrapped.add(guildId);
        await player.play({ clientTrack: player.queue.current, paused: false });
        this.emitStateChange(guildId);
        return;
      }
    }

    if (amount > 1 && amount > player.queue.tracks.length) {
      throw new Error(`Cannot skip ${amount} tracks - only ${player.queue.tracks.length} queued.`);
    }

    if (player.queue.tracks.length === 0) {
      if (!player.queue.current && !player.playing) {
        throw new Error("Nothing is currently playing.");
      }
      await player.skip(0, false);
    } else {
      await player.skip(amount > 1 ? amount : 0, false);
    }
    this.emitStateChange(guildId);
  }

  private getEffectivePosition(guildId: string, player: Player): number {
    let position = typeof player.position === "number" ? player.position : 0;
    const recent = this.recentSeeks.get(guildId);
    if (recent) {
      const elapsed = Date.now() - recent.at;
      if (elapsed < 2500) {
        const expected = player.paused ? recent.target : recent.target + elapsed;
        if (Math.abs(position - expected) > 2000) {
          const duration = player.queue.current?.info.duration || expected;
          position = Math.min(duration, Math.max(0, Math.round(expected)));
        }
      }
    }
    return position;
  }

  async previous(guildId: string): Promise<"restarted" | "previous"> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");

    const current = player.queue.current;
    if (
      current &&
      current.info.isSeekable &&
      !current.info.isStream &&
      this.getEffectivePosition(guildId, player) > 5000
    ) {
      await this.seek(guildId, 0);
      return "restarted";
    }

    if (player.queue.previous.length > 0) {
      await this.playPrevious(guildId, 0);
      return "previous";
    }

    if (current?.info.isSeekable && !current.info.isStream) {
      await this.seek(guildId, 0);
      return "restarted";
    }

    throw new Error("No previous track in history.");
  }

  async seek(guildId: string, positionMs: number): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player || !player.queue.current) {
      throw new Error("Nothing is currently playing.");
    }
    if (!player.queue.current.info.isSeekable) {
      throw new Error("Current track does not support seeking.");
    }
    const clamped = Math.round(
      Math.max(0, Math.min(positionMs, player.queue.current.info.duration || positionMs))
    );
    this.recentSeeks.set(guildId, { target: clamped, at: Date.now() });
    await player.seek(clamped);
    this.onStateChange(guildId);
  }

  async setVolume(guildId: string, volume: number): Promise<number> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    this.uiVolumes.set(guildId, clamped);

    let entry = this.pendingVolumeUpdates.get(guildId);
    if (entry) {
      entry.target = clamped;
      if (entry.inFlight) {
        return clamped;
      }
    } else {
      entry = { target: clamped, inFlight: false };
      this.pendingVolumeUpdates.set(guildId, entry);
    }

    entry.inFlight = true;
    let finalTargetUi = clamped;
    try {
      while (true) {
        const elapsed = Date.now() - (this.lastVolumeRpcAt.get(guildId) ?? 0);
        if (elapsed < 100) {
          await new Promise((resolve) => setTimeout(resolve, 100 - elapsed));
        }
        const targetUi = entry.target;
        finalTargetUi = targetUi;
        const lavalinkVol = uiVolumeToLavalink(targetUi);
        if (this.lastSentLavalinkVolume.get(guildId) !== lavalinkVol) {
          this.lastVolumeRpcAt.set(guildId, Date.now());
          await player.setVolume(lavalinkVol);
          this.lastSentLavalinkVolume.set(guildId, lavalinkVol);
        }
        if (entry.target === targetUi) {
          break;
        }
      }
      if (this.db.getGuildSettings(guildId).defaultVolume !== finalTargetUi) {
        this.db.updateGuildSettings(guildId, { defaultVolume: finalTargetUi });
      }
      this.emitStateChange(guildId);
    } finally {
      entry.inFlight = false;
      if (this.pendingVolumeUpdates.get(guildId) === entry) {
        this.pendingVolumeUpdates.delete(guildId);
      }
    }

    return clamped;
  }

  async setRepeatMode(guildId: string, mode: RepeatModeType): Promise<RepeatModeType> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    this.repeatModes.set(guildId, mode);
    if (mode !== "queue") {
      this.queueLoopWrapped.delete(guildId);
    }
    // Keep lavalink-client's internal repeatMode off for "queue" so it doesn't push duplicate
    // tracks after Autoplay; we handle timeline queue wrap-around ourselves.
    await player.setRepeatMode(mode === "track" ? "track" : "off");
    this.emitStateChange(guildId);
    return mode;
  }

  async shuffle(guildId: string): Promise<number> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const { manual, combined } = shuffleManualQueue(player.queue.tracks, (t) =>
      this.isAutoplayTrack(t)
    );
    if (manual.length < 2) {
      throw new Error("Need at least 2 queued tracks to shuffle.");
    }
    player.queue.tracks.splice(0, player.queue.tracks.length, ...combined);
    await player.queue.utils.save();
    this.emitStateChange(guildId);
    return manual.length;
  }

  async moveTrack(guildId: string, from: number, to: number): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const len = player.queue.tracks.length;
    if (from < 0 || from >= len || to < 0 || to >= len) {
      throw new Error("Track position is out of range.");
    }
    if (from === to) return;

    const target = player.queue.tracks[from];
    const wasAutoplay = this.isAutoplayTrack(target);
    const firstAutoIdx = player.queue.tracks.findIndex((t) => this.isAutoplayTrack(t));

    // Strictly separate manual queue and Autoplay sections
    if (!wasAutoplay && firstAutoIdx !== -1 && to >= firstAutoIdx) {
      return;
    }
    if (wasAutoplay && firstAutoIdx !== -1 && to < firstAutoIdx) {
      return;
    }

    await player.queue.splice(from, 1);
    await player.queue.add(target, to);
    await player.queue.utils.save();
    this.emitStateChange(guildId);
  }

  async swapTracks(
    guildId: string,
    firstIndex: number,
    secondIndex: number
  ): Promise<{ first: TrackDTO; second: TrackDTO }> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const len = player.queue.tracks.length;
    if (firstIndex < 0 || firstIndex >= len || secondIndex < 0 || secondIndex >= len) {
      throw new Error("Track positions are out of range.");
    }
    if (firstIndex === secondIndex) {
      throw new Error("Provide two different queue positions to swap.");
    }
    const first = player.queue.tracks[firstIndex];
    const second = player.queue.tracks[secondIndex];
    if (this.isAutoplayTrack(first) || this.isAutoplayTrack(second)) {
      throw new Error("Autoplay suggestions cannot be swapped.");
    }

    const updated = [...player.queue.tracks];
    [updated[firstIndex], updated[secondIndex]] = [updated[secondIndex], updated[firstIndex]];
    await player.queue.splice(0, len);
    await player.queue.add(updated);
    await player.queue.utils.save();
    this.emitStateChange(guildId);
    return { first: trackToDTO(first), second: trackToDTO(second) };
  }

  canRemoveTrack(guildId: string, userId: string, index: number): boolean {
    if (this.isPrivileged(guildId, userId)) return true;
    const player = this.getPlayer(guildId);
    if (!player || index < 0 || index >= player.queue.tracks.length) return true;
    const track = player.queue.tracks[index];
    if (this.isAutoplayTrack(track)) return true;
    const req = extractRequester(track.requester) ?? extractRequester(track.userData?.requester);
    return req?.id === userId;
  }

  async removeTrack(guildId: string, index: number): Promise<TrackDTO | null> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    if (index < 0 || index >= player.queue.tracks.length) {
      throw new Error("Track position is out of range.");
    }
    const removed = trackToDTO(player.queue.tracks[index]);
    await player.queue.splice(index, 1);
    this.emitStateChange(guildId);
    return removed;
  }

  canRemovePreviousTrack(guildId: string, userId: string, index: number): boolean {
    if (this.isPrivileged(guildId, userId)) return true;
    const player = this.getPlayer(guildId);
    if (!player || index < 0 || index >= player.queue.previous.length) return true;
    const track = player.queue.previous[index];
    if (this.isAutoplayTrack(track)) return true;
    const req = extractRequester(track.requester) ?? extractRequester(track.userData?.requester);
    return req?.id === userId;
  }

  async removePreviousTrack(guildId: string, index: number): Promise<TrackDTO | null> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    if (index < 0 || index >= player.queue.previous.length) {
      throw new Error("Previous track position is out of range.");
    }
    const [target] = player.queue.previous.splice(index, 1);
    const removed = target ? trackToDTO(target) : null;
    await player.queue.utils.save();
    this.emitStateChange(guildId);
    return removed;
  }

  async movePreviousTrack(guildId: string, from: number, to: number): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const len = player.queue.previous.length;
    if (from < 0 || from >= len || to < 0 || to >= len) {
      throw new Error("Previous track position is out of range.");
    }
    if (from === to) return;
    const [target] = player.queue.previous.splice(from, 1);
    player.queue.previous.splice(to, 0, target);
    await player.queue.utils.save();
    this.emitStateChange(guildId);
  }

  async movePreviousToQueue(
    guildId: string,
    previousIndex: number,
    queueIndex: number
  ): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    if (previousIndex < 0 || previousIndex >= player.queue.previous.length) {
      throw new Error("Previous track position is out of range.");
    }
    const [target] = player.queue.previous.splice(previousIndex, 1);
    if (!target) return;
    this.clearAutoplayFlag(target);

    if (target.info.identifier) {
      for (let i = player.queue.tracks.length - 1; i >= 0; i--) {
        const existing = player.queue.tracks[i];
        if (
          this.isAutoplayTrack(existing) &&
          existing.info.identifier === target.info.identifier
        ) {
          await player.queue.splice(i, 1);
        }
      }
    }

    const firstAutoIdx = player.queue.tracks.findIndex((t) => this.isAutoplayTrack(t));
    const maxInsert = firstAutoIdx === -1 ? player.queue.tracks.length : firstAutoIdx;
    const clampedIdx = Math.max(0, Math.min(queueIndex, maxInsert));
    await player.queue.add(target, clampedIdx);
    await player.queue.utils.save();
    this.emitStateChange(guildId);
  }

  async moveQueueToPrevious(
    guildId: string,
    queueIndex: number,
    previousIndex: number
  ): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    if (queueIndex < 0 || queueIndex >= player.queue.tracks.length) {
      throw new Error("Track position is out of range.");
    }
    const target = player.queue.tracks[queueIndex];
    if (this.isAutoplayTrack(target)) {
      throw new Error("Autoplay suggestions cannot be dragged into the main queue.");
    }
    this.clearAutoplayFlag(target);
    await player.queue.splice(queueIndex, 1);

    const insertIdx = Math.max(0, Math.min(previousIndex, player.queue.previous.length));
    player.queue.previous.splice(insertIdx, 0, target as Track);
    await player.queue.utils.save();
    this.emitStateChange(guildId);
  }

  async moveCurrentToQueue(guildId: string, queueIndex: number): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player || !player.queue.current) {
      throw new Error("Nothing is currently playing.");
    }
    const firstAutoIdx = player.queue.tracks.findIndex((t) => this.isAutoplayTrack(t));
    const manualLen = firstAutoIdx === -1 ? player.queue.tracks.length : firstAutoIdx;
    const shiftCount = Math.max(0, Math.min(Math.floor(queueIndex), manualLen));
    if (shiftCount === 0) {
      return;
    }

    // Keep the currently playing song playing uninterrupted; shift the tracks
    // passed over from Up Next into Previous (above current) in chronological order.
    const moved = player.queue.tracks.slice(0, shiftCount);
    await player.queue.splice(0, shiftCount);
    for (const track of moved) {
      this.clearAutoplayFlag(track);
      this.pushPrevious(player, track);
    }
    await player.queue.utils.save();
    this.emitStateChange(guildId);
  }

  async moveCurrentToPrevious(guildId: string, previousIndex: number): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player || !player.queue.current) {
      throw new Error("Nothing is currently playing.");
    }
    const shiftCount = Math.max(
      0,
      Math.min(Math.floor(previousIndex), player.queue.previous.length)
    );
    if (shiftCount === 0) {
      return;
    }

    // Keep the currently playing song playing uninterrupted; shift the tracks
    // passed over from Previous into the front of Up Next (below current) in chronological order.
    const moved = player.queue.previous.splice(0, shiftCount).reverse();
    for (const track of moved) {
      this.clearAutoplayFlag(track);
    }
    if (moved.length > 0) {
      await player.queue.add(moved, 0);
    }
    await player.queue.utils.save();
    this.emitStateChange(guildId);
  }

  private splitManualAndAutoplay(tracks: readonly (Track | UnresolvedTrack)[]): {
    manual: (Track | UnresolvedTrack)[];
    autoplay: (Track | UnresolvedTrack)[];
  } {
    const manual: (Track | UnresolvedTrack)[] = [];
    const autoplay: (Track | UnresolvedTrack)[] = [];
    for (const track of tracks) {
      if (this.isAutoplayTrack(track)) {
        autoplay.push(track);
      } else {
        manual.push(track);
      }
    }
    return { manual, autoplay };
  }

  async removeDuplicates(guildId: string): Promise<number> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const { manual, autoplay } = this.splitManualAndAutoplay(player.queue.tracks);
    if (manual.length === 0) return 0;

    const seen = new Set<string>();
    if (player.queue.current) {
      for (const k of getTrackDedupeKeys(player.queue.current)) {
        seen.add(k);
      }
    }

    const kept: (Track | UnresolvedTrack)[] = [];
    let removed = 0;
    for (const track of manual) {
      const keys = getTrackDedupeKeys(track);
      if (keys.some((k) => seen.has(k))) {
        removed += 1;
      } else {
        kept.push(track);
        for (const k of keys) seen.add(k);
      }
    }

    if (removed > 0) {
      player.queue.tracks.splice(0, player.queue.tracks.length, ...kept, ...autoplay);
      await player.queue.utils.save();
      this.emitStateChange(guildId);
    }
    return removed;
  }

  async removeByAbsentUsers(guildId: string, presentMemberIds: Set<string>): Promise<number> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const { manual, autoplay } = this.splitManualAndAutoplay(player.queue.tracks);
    if (manual.length === 0) return 0;

    const botId = this.client.user?.id;
    const kept: (Track | UnresolvedTrack)[] = [];
    let removed = 0;
    for (const track of manual) {
      const req = extractRequester(track.requester) ?? extractRequester(track.userData?.requester);
      if (req?.id && req.id !== botId && !presentMemberIds.has(req.id)) {
        removed += 1;
      } else {
        kept.push(track);
      }
    }

    if (removed > 0) {
      player.queue.tracks.splice(0, player.queue.tracks.length, ...kept, ...autoplay);
      await player.queue.utils.save();
      this.emitStateChange(guildId);
    }
    return removed;
  }

  async removeRange(guildId: string, startPos: number, endPos: number): Promise<number> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const { manual, autoplay } = this.splitManualAndAutoplay(player.queue.tracks);
    if (manual.length === 0) {
      throw new Error("The queue is empty.");
    }
    const start = Math.floor(startPos);
    const end = Math.floor(endPos);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end < start || start > manual.length) {
      throw new Error("Track range is out of range.");
    }
    const clampedEnd = Math.min(end, manual.length);
    const deleteCount = clampedEnd - start + 1;
    manual.splice(start - 1, deleteCount);
    player.queue.tracks.splice(0, player.queue.tracks.length, ...manual, ...autoplay);
    await player.queue.utils.save();
    this.emitStateChange(guildId);
    return deleteCount;
  }

  async reverseQueue(guildId: string): Promise<number> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const { manual, autoplay } = this.splitManualAndAutoplay(player.queue.tracks);
    if (manual.length < 2) {
      throw new Error("Need at least 2 queued tracks to reverse.");
    }
    manual.reverse();
    player.queue.tracks.splice(0, player.queue.tracks.length, ...manual, ...autoplay);
    await player.queue.utils.save();
    this.emitStateChange(guildId);
    return manual.length;
  }

  async bumpTrack(guildId: string, pos: number): Promise<TrackDTO> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    const { manual, autoplay } = this.splitManualAndAutoplay(player.queue.tracks);
    const index = Math.floor(pos) - 1;
    if (!Number.isFinite(index) || index < 0 || index >= manual.length) {
      throw new Error("Track position is out of range.");
    }
    const [target] = manual.splice(index, 1);
    manual.unshift(target);
    if (index > 0) {
      player.queue.tracks.splice(0, player.queue.tracks.length, ...manual, ...autoplay);
      await player.queue.utils.save();
      this.emitStateChange(guildId);
    }
    return trackToDTO(target);
  }

  async playRadioStream(
    guildId: string,
    voiceChannelId: string,
    url: string,
    title: string,
    requester: RequesterInfo,
    textChannelId?: string
  ): Promise<TrackDTO> {
    const trimmedUrl = url.trim();
    if (!isUrl(trimmedUrl)) {
      throw new Error("Provide a valid HTTP or HTTPS radio stream URL.");
    }
    const player = await this.ensurePlayer(guildId, voiceChannelId, textChannelId);
    const node = this.getConnectedNode();
    const res = await node.search({ query: trimmedUrl }, requester);
    if (res.loadType === "error" || !res.tracks || res.tracks.length === 0) {
      throw new Error(
        res.loadType === "error"
          ? res.exception?.message || "Failed to load live radio stream."
          : "No playable audio stream found at that URL."
      );
    }

    const track = res.tracks[0];
    const cleanTitle = title.trim() || track.info?.title || "Live Radio";
    track.info.title = cleanTitle;
    track.info.isStream = true;
    track.requester = requester;
    track.userData = {
      ...(track.userData && typeof track.userData === "object" ? track.userData : {}),
      isRadio: 1,
      radioName: cleanTitle,
      requester: {
        id: requester.id,
        username: requester.username,
        avatarUrl: requester.avatarUrl,
      },
    };

    this.clearStuckRecovery(guildId, true);
    this.clearInactivityTimer(guildId);
    this.clearEmptyVcTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);
    this.queueLoopWrapped.delete(guildId);
    this.activePlaylistNames.delete(guildId);
    this.queueNames.set(guildId, cleanTitle);

    await this.clearAutoplayTracksFromQueue(player);
    await player.play({ clientTrack: track, paused: false });
    await player.queue.utils.save().catch(() => {});
    this.emitStateChange(guildId);
    return trackToDTO(track);
  }

  async speakTts(
    guildId: string,
    voiceChannelId: string,
    text: string,
    requester: RequesterInfo,
    textChannelId?: string,
    voice?: string
  ): Promise<void> {
    const clipped = text.trim().slice(0, 300);
    if (!clipped) {
      throw new Error("Provide text to speak.");
    }
    const player = await this.ensurePlayer(guildId, voiceChannelId, textChannelId);
    const node = this.getConnectedNode();
    const encodedText = encodeURIComponent(clipped);
    const voiceQuery = voice?.trim() ? `?voice=${encodeURIComponent(voice.trim())}` : "";
    let res;
    try {
      res = await node.search({ query: `ftts://${encodedText}${voiceQuery}` }, requester);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(
        /flowery|ftts/i.test(msg)
          ? "Flowery TTS is not enabled on the Lavalink node. Set FLOWERY_TTS_ENABLED=true and restart Lavalink."
          : msg
      );
    }
    if (res.loadType === "error" || !res.tracks || res.tracks.length === 0) {
      throw new Error(
        res.loadType === "error"
          ? res.exception?.message || "Failed to generate TTS audio."
          : "Flowery TTS is not enabled or returned no audio. Set FLOWERY_TTS_ENABLED=true and restart Lavalink."
      );
    }

    const ttsTrack = res.tracks[0];
    ttsTrack.requester = requester;
    ttsTrack.userData = {
      ...(ttsTrack.userData && typeof ttsTrack.userData === "object" ? ttsTrack.userData : {}),
      isTts: 1,
      requester: {
        id: requester.id,
        username: requester.username,
        avatarUrl: requester.avatarUrl,
      },
    };

    this.clearStuckRecovery(guildId, true);
    this.clearInactivityTimer(guildId);
    await player.play({ clientTrack: ttsTrack, paused: false });
    await player.queue.utils.save().catch(() => {});
  }

  async clearQueue(guildId: string): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    if (player.queue.tracks.length > 0) {
      await player.queue.splice(0, player.queue.tracks.length);
    }
    this.emitStateChange(guildId);
  }

  async dismissQueue(guildId: string): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    this.dismissedGuilds.set(guildId, Date.now());
    this.clearStuckRecovery(guildId, true);
    this.pendingSleepPause.delete(guildId);
    this.invalidateAutoplay(guildId);
    this.queueNames.delete(guildId);
    this.recentSeeks.delete(guildId);

    if (player.queue.tracks.length > 0) {
      await player.queue.splice(0, player.queue.tracks.length);
    }
    if (player.queue.previous.length > 0) {
      player.queue.previous.splice(0, player.queue.previous.length);
    }

    await player.stopPlaying(true, false);
    player.queue.current = null;
    player.playing = false;
    player.paused = false;

    await player.queue.utils.save();
    this.activePlaylistNames.delete(guildId);
    this.queueLoopWrapped.delete(guildId);
    this.clearEmptyVcTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);
    this.scheduleInactivityCheck(guildId);
    this.emitStateChange(guildId);
  }

  async stop(guildId: string): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) return;
    this.clearStuckRecovery(guildId, true);
    this.clearInactivityTimer(guildId);
    this.clearEmptyVcTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    this.activePlaylistNames.delete(guildId);
    this.queueLoopWrapped.delete(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);
    this.clearAllVoteActions(guildId);
    await player.destroy("Stopped by user");
    this.onStateChange(guildId);
  }

  private isAutoplayTrack(track: Track | UnresolvedTrack): boolean {
    const userData = track.userData as Record<string, unknown> | undefined;
    return userData?.isAutoplay === 1 || userData?.isAutoplay === true;
  }

  private markAsAutoplay(track: Track | UnresolvedTrack): void {
    track.userData = { ...(track.userData ?? {}), isAutoplay: 1 };
  }

  private clearAutoplayFlag(track: Track | UnresolvedTrack): void {
    if (track.userData && typeof track.userData === "object") {
      track.userData = { ...track.userData, isAutoplay: 0 };
    }
  }

  private async clearAutoplayTracksFromQueue(player: Player): Promise<void> {
    if (!player.queue.tracks.some((t) => this.isAutoplayTrack(t))) return;
    const manualTracks = player.queue.tracks.filter((t) => !this.isAutoplayTrack(t));
    await player.queue.splice(0, player.queue.tracks.length);
    if (manualTracks.length > 0) {
      await player.queue.add(manualTracks);
    }
    await player.queue.utils.save();
  }

  private getVoiceListenerIds(guildId: string, extraUserId?: string): string[] {
    const ids = new Set<string>();
    if (extraUserId) ids.add(extraUserId);
    const guild = this.client.guilds.cache.get(guildId);
    const player = this.getPlayer(guildId);
    if (guild && player?.voiceChannelId) {
      const vc = guild.channels.cache.get(player.voiceChannelId);
      if (vc && vc.isVoiceBased()) {
        for (const member of vc.members.values()) {
          if (!member.user.bot) ids.add(member.id);
        }
      }
    }
    return [...ids];
  }

  private async getAutoplayCandidates(
    seed: TrackDTO,
    mood: AutoplayMood,
    excludedIds: Set<string>,
    requester: RequesterInfo | undefined,
    limit = 10,
    listenerUserIds: string[] = []
  ): Promise<(Track | UnresolvedTrack)[]> {
    const normTitle = (raw: string) =>
      raw
        .toLowerCase()
        .replace(/\(.*?\)|\[.*?\]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();

    const seedNormTitle = normTitle(seed.title || "");
    const cleanAuthor = (seed.author || "").replace(/\s*-\s*Topic$/i, "").trim();
    const seedAuthor = cleanAuthor.toLowerCase();
    const cleanTitle = (seed.title || "").replace(/\(.*?\)|\[.*?\]/g, "").trim();

    const searchQuery = async (
      query: string,
      preferredSource: SearchPlatform = "ytmsearch"
    ): Promise<(Track | UnresolvedTrack)[]> => {
      const q = query.trim();
      if (!q) return [];
      try {
        const node = this.getConnectedNode();
        const res = await node.search({ query: q, source: preferredSource }, requester);
        if (res.loadType !== "error" && res.tracks.length > 0) {
          return res.tracks;
        }
        if (preferredSource !== "ytsearch") {
          const fallback = await node.search({ query: q, source: "ytsearch" }, requester);
          if (fallback.loadType !== "error") {
            return fallback.tracks;
          }
        }
      } catch {
        // Ignore transient search failures per mood branch
      }
      return [];
    };

    const isSameArtist = (t: Track | UnresolvedTrack) => {
      if (!seedAuthor) return false;
      const a = (t.info.author || "").replace(/\s*-\s*Topic$/i, "").trim().toLowerCase();
      return Boolean(a && (a === seedAuthor || a.includes(seedAuthor) || seedAuthor.includes(a)));
    };

    const basePool = await this.fetchRelatedLavalinkTracks(seed, requester, 25);
    const baseTopIds = new Set(
      basePool
        .slice(0, 8)
        .map((t) => t.info.identifier)
        .filter((id): id is string => Boolean(id))
    );

    const userKnownTracks: TrackDTO[] = [];
    const userKnownSeen = new Set<string>();
    for (const uid of listenerUserIds) {
      try {
        const liked = this.db.ensureLikedPlaylist(uid);
        for (const t of liked.tracks.slice(0, 25)) {
          if (!t.isStream && !userKnownSeen.has(t.identifier)) {
            userKnownSeen.add(t.identifier);
            userKnownTracks.push(t);
          }
        }
        const hist = this.db.getPlayHistory(uid, 40);
        for (const h of hist) {
          if (!h.track.isStream && !userKnownSeen.has(h.track.identifier)) {
            userKnownSeen.add(h.track.identifier);
            userKnownTracks.push(h.track);
          }
        }
      } catch {
        // Ignore if listener history lookup fails
      }
    }

    let orderedPool: (Track | UnresolvedTrack)[] = [];

    switch (mood) {
      case "familiar": {
        const artistSongs = cleanAuthor ? await searchQuery(cleanAuthor, "ytmsearch") : [];
        const baseSameArtist = basePool.filter((t) => isSameArtist(t));
        const userLavalink = userKnownTracks
          .filter((t) => !excludedIds.has(t.identifier) && t.identifier !== seed.identifier)
          .map((t) => this.dtoToLavalinkTrack(t, requester));

        const primaryFamiliar: (Track | UnresolvedTrack)[] = [];
        const maxLen = Math.max(artistSongs.length, userLavalink.length);
        for (let i = 0; i < maxLen; i++) {
          if (i < userLavalink.length) primaryFamiliar.push(userLavalink[i]);
          if (i < artistSongs.length) primaryFamiliar.push(artistSongs[i]);
        }
        orderedPool = [...primaryFamiliar, ...baseSameArtist, ...basePool];
        break;
      }

      case "discover": {
        const knownIds = new Set<string>([
          ...userKnownTracks.map((t) => t.identifier),
          ...basePool
            .slice(0, 6)
            .map((t) => t.info.identifier)
            .filter((id): id is string => Boolean(id)),
        ]);

        const nonSeedArtists = basePool.filter(
          (t, idx) => !isSameArtist(t) && YOUTUBE_ID_REGEX.test(t.info.identifier || "") && idx >= 2
        );
        const hopSeed = nonSeedArtists[0] ?? basePool.find((t) => YOUTUBE_ID_REGEX.test(t.info.identifier || ""));
        let secondHop: (Track | UnresolvedTrack)[] = [];
        if (hopSeed?.info.identifier) {
          try {
            const node = this.getConnectedNode();
            const hopRes = await node.search(
              {
                query: `https://www.youtube.com/watch?v=${hopSeed.info.identifier}&list=RD${hopSeed.info.identifier}`,
              },
              requester
            );
            if (hopRes.loadType !== "error") {
              secondHop = hopRes.tracks;
            }
          } catch {
            // Continue with discover search below
          }
        }
        const discoverSearch = await searchQuery(
          `similar artists to ${cleanAuthor || cleanTitle}`,
          "ytmsearch"
        );

        const combined = [...secondHop, ...discoverSearch, ...basePool.filter((t) => !isSameArtist(t))];
        const fresh = combined.filter(
          (t) => !isSameArtist(t) && !knownIds.has(t.info.identifier || "")
        );
        const otherNonArtist = combined.filter((t) => !isSameArtist(t));
        orderedPool = [...fresh, ...otherNonArtist, ...basePool];
        break;
      }

      case "popular": {
        const [artistHits, topicHits] = await Promise.all([
          cleanAuthor ? searchQuery(`${cleanAuthor} greatest hits popular songs`) : Promise.resolve([]),
          searchQuery(`${cleanTitle} ${cleanAuthor} top hits`),
        ]);
        const merged = [...artistHits, ...topicHits];
        const fresh = merged.filter((t) => !baseTopIds.has(t.info.identifier || ""));
        orderedPool = [...fresh, ...merged, ...basePool];
        break;
      }

      case "deep_cuts": {
        const [acousticLive, albumCuts] = await Promise.all([
          cleanAuthor ? searchQuery(`${cleanAuthor} acoustic live version b-side`) : Promise.resolve([]),
          cleanAuthor ? searchQuery(`${cleanAuthor} underrated album track`) : Promise.resolve([]),
        ]);
        const deepBase = basePool.slice(8).reverse();
        const combined = [...acousticLive, ...deepBase, ...albumCuts];
        const fresh = combined.filter((t) => !baseTopIds.has(t.info.identifier || ""));
        orderedPool = [...fresh, ...combined, ...basePool.slice().reverse()];
        break;
      }

      case "chill": {
        const [artistChill, songChill] = await Promise.all([
          cleanAuthor ? searchQuery(`${cleanAuthor} chill acoustic slow`) : Promise.resolve([]),
          searchQuery(`${cleanTitle} lofi chill acoustic`),
        ]);
        let chillPool = [...artistChill, ...songChill];
        if (chillPool.length < 6) {
          const genericChill = await searchQuery("chill mellow acoustic indie");
          chillPool = [...chillPool, ...genericChill];
        }
        const fresh = chillPool.filter((t) => !baseTopIds.has(t.info.identifier || ""));
        orderedPool = [...fresh, ...chillPool, ...basePool];
        break;
      }

      case "upbeat": {
        const [artistUpbeat, songUpbeat] = await Promise.all([
          cleanAuthor ? searchQuery(`${cleanAuthor} upbeat remix energetic`) : Promise.resolve([]),
          searchQuery(`${cleanTitle} upbeat dance pop`),
        ]);
        let upbeatPool = [...artistUpbeat, ...songUpbeat];
        if (upbeatPool.length < 6) {
          const genericUpbeat = await searchQuery("upbeat energetic pop electronic");
          upbeatPool = [...upbeatPool, ...genericUpbeat];
        }
        const fresh = upbeatPool.filter((t) => !baseTopIds.has(t.info.identifier || ""));
        orderedPool = [...fresh, ...upbeatPool, ...basePool];
        break;
      }

      case "all":
      default:
        orderedPool = basePool;
        break;
    }

    const seenIds = new Set<string>(excludedIds);
    const seenTitles = new Set<string>(seedNormTitle ? [seedNormTitle] : []);
    const picked: (Track | UnresolvedTrack)[] = [];

    for (const candidate of orderedPool) {
      if (candidate.info.isStream) continue;
      const cid = candidate.info.identifier;
      if (cid && seenIds.has(cid)) continue;
      const cTitle = normTitle(candidate.info.title || "");
      if (cTitle && seenTitles.has(cTitle)) continue;

      if (cid) seenIds.add(cid);
      if (cTitle) seenTitles.add(cTitle);
      this.markAsAutoplay(candidate);
      picked.push(candidate);
      if (picked.length >= limit) break;
    }

    return picked;
  }

  private filterAutoplayCandidates(
    guildId: string,
    candidates: (Track | UnresolvedTrack)[]
  ): (Track | UnresolvedTrack)[] {
    const settings = this.db.getGuildSettings(guildId);
    const blacklist = settings.blacklistedTerms ?? [];
    const maxDurMs =
      settings.maxTrackDurationMinutes > 0 ? settings.maxTrackDurationMinutes * 60_000 : 0;

    return candidates.filter((cand) => {
      const dto = trackToDTO(cand);
      if (matchesTrackBlacklist(dto, blacklist)) return false;
      if (maxDurMs > 0 && !dto.isStream && dto.duration > maxDurMs) return false;
      if (
        settings.ytmHideMusicVideos &&
        (dto.sourceName.toLowerCase() === "youtubemusic" ||
          dto.sourceName.toLowerCase() === "youtube") &&
        isOfficialMusicVideoTitle(dto.title)
      ) {
        return false;
      }
      return true;
    });
  }

  async populateAutoplayQueue(
    guildId: string,
    replaceExisting = false,
    preferredUserId?: string
  ): Promise<number> {
    if (!this.isAutoplayEnabled(guildId)) return 0;
    if (!replaceExisting && this.autoplayInFlight.has(guildId)) return 0;

    const player = this.getPlayer(guildId);
    if (!player) return 0;

    const gen = (this.autoplayGeneration.get(guildId) ?? 0) + 1;
    this.autoplayGeneration.set(guildId, gen);
    this.autoplayInFlight.set(guildId, gen);

    try {
      const manualTracks = player.queue.tracks.filter(
        (t) =>
          !this.isAutoplayTrack(t) &&
          !isSpecialTrackFlag(t, "isTts") &&
          !isSpecialTrackFlag(t, "isRadio")
      );
      const seedTrack =
        manualTracks[manualTracks.length - 1] ??
        (player.queue.current &&
        !isSpecialTrackFlag(player.queue.current, "isTts") &&
        !isSpecialTrackFlag(player.queue.current, "isRadio") &&
        !player.queue.current.info?.isStream
          ? player.queue.current
          : null) ??
        player.queue.previous.find(
          (t) => !isSpecialTrackFlag(t, "isTts") && !isSpecialTrackFlag(t, "isRadio") && !t.info?.isStream
        );
      if (!seedTrack) return 0;

      if (replaceExisting) {
        await this.clearAutoplayTracksFromQueue(player);
        this.onStateChange(guildId);
      }

      const existingAutoCount = player.queue.tracks.filter((t) => this.isAutoplayTrack(t)).length;
      if (!replaceExisting && existingAutoCount >= 6) {
        return 0;
      }

      const excludedIds = new Set<string>();
      if (player.queue.current?.info.identifier) {
        excludedIds.add(player.queue.current.info.identifier);
      }
      for (const prev of player.queue.previous.slice(0, 20)) {
        if (prev.info.identifier) excludedIds.add(prev.info.identifier);
      }
      for (const qTrack of player.queue.tracks) {
        if (qTrack.info.identifier) excludedIds.add(qTrack.info.identifier);
      }

      const mood = this.autoplayMoods.get(guildId) ?? "all";
      const targetAdd = Math.max(8, 10 - existingAutoCount);
      const botRequester = this.client.user ? userToRequester(this.client.user) : undefined;
      const listeners = this.getVoiceListenerIds(guildId, preferredUserId);
      const candidates = await this.getAutoplayCandidates(
        trackToDTO(seedTrack),
        mood,
        excludedIds,
        botRequester,
        targetAdd,
        listeners
      );

      if (this.autoplayGeneration.get(guildId) !== gen || !this.isAutoplayEnabled(guildId)) {
        return 0;
      }

      const finalCandidates = this.filterAutoplayCandidates(guildId, candidates);

      if (finalCandidates.length > 0) {
        await player.queue.add(finalCandidates);
        await player.queue.utils.save();
        this.onStateChange(guildId);
      }
      return finalCandidates.length;
    } catch (error) {
      console.warn(`[Autoplay] Failed to populate queue for guild ${guildId}:`, error);
      return 0;
    } finally {
      if (this.autoplayInFlight.get(guildId) === gen) {
        this.autoplayInFlight.delete(guildId);
      }
    }
  }

  async refreshAutoplay(guildId: string, preferredUserId?: string): Promise<number> {
    if (!this.isAutoplayEnabled(guildId)) {
      this.autoplayOverrides.set(guildId, true);
      this.emitStateChange(guildId);
    }
    return this.populateAutoplayQueue(guildId, true, preferredUserId);
  }

  async toggleAutoplay(
    guildId: string,
    enabled: boolean,
    preferredUserId?: string
  ): Promise<boolean> {
    this.autoplayOverrides.set(guildId, enabled);
    this.emitStateChange(guildId);

    const player = this.getPlayer(guildId);
    if (player) {
      if (enabled) {
        await this.populateAutoplayQueue(guildId, false, preferredUserId);
      } else {
        this.invalidateAutoplay(guildId);
        await this.clearAutoplayTracksFromQueue(player);
        this.emitStateChange(guildId);
      }
    }

    return enabled;
  }

  async setAutoplayMood(
    guildId: string,
    mood: AutoplayMood,
    preferredUserId?: string
  ): Promise<AutoplayMood> {
    this.autoplayMoods.set(guildId, mood);
    this.autoplayOverrides.set(guildId, true);
    this.emitStateChange(guildId);
    await this.populateAutoplayQueue(guildId, true, preferredUserId);
    return mood;
  }

  isAutoplayEnabled(guildId: string): boolean {
    if (this.autoplayOverrides.has(guildId)) {
      return Boolean(this.autoplayOverrides.get(guildId));
    }
    return this.db.getGuildSettings(guildId).autoplay;
  }

  getAutoplayMood(guildId: string): AutoplayMood {
    return this.autoplayMoods.get(guildId) ?? "all";
  }

  private getActiveFilterSet(guildId: string): Set<FilterPreset> {
    let set = this.activeFilterSets.get(guildId);
    if (!set) {
      set = new Set<FilterPreset>();
      this.activeFilterSets.set(guildId, set);
    }
    return set;
  }

  private syncPrimaryActiveFilter(guildId: string): FilterPreset {
    const set = this.activeFilterSets.get(guildId);
    if (!set || set.size === 0) {
      this.activeFilters.set(guildId, "none");
      return "none";
    }
    const items = [...set];
    const primary = items[items.length - 1];
    this.activeFilters.set(guildId, primary);
    return primary;
  }

  private normalizeFullEqBands(bands: EqualizerBandDTO[]): EqualizerBandDTO[] {
    const merged = Array.from({ length: 15 }, (_, band) => ({ band, gain: 0 }));
    for (const item of bands) {
      const band = Math.round(item.band);
      if (Number.isInteger(band) && band >= 0 && band <= 14 && Number.isFinite(item.gain)) {
        merged[band] = {
          band,
          gain: Math.round(Math.max(-0.25, Math.min(1.0, item.gain)) * 1000) / 1000,
        };
      }
    }
    return merged;
  }

  private async enableFilterPreset(
    player: Player,
    guildId: string,
    preset: FilterPreset,
    activeSet: Set<FilterPreset>
  ): Promise<void> {
    const eqKey = EQ_PRESET_MAP[preset];
    if (eqKey) {
      for (const existing of [...activeSet]) {
        if (EQ_PRESET_MAP[existing]) activeSet.delete(existing);
      }
      const bands = EQList[eqKey].map((b) => ({ band: b.band, gain: b.gain }));
      await player.filterManager.setEQ(bands);
      this.eqBandsMap.set(guildId, this.normalizeFullEqBands(bands));
      activeSet.add(preset);
      return;
    }

    const fm = player.filterManager;
    const flags = fm.filters;
    switch (preset) {
      case "none":
        break;
      case "nightcore":
        activeSet.delete("vaporwave");
        this.timescales.delete(guildId);
        if (!flags?.nightcore) {
          await fm.toggleNightcore();
        }
        activeSet.add("nightcore");
        break;
      case "vaporwave":
        activeSet.delete("nightcore");
        this.timescales.delete(guildId);
        if (!flags?.vaporwave) {
          await fm.toggleVaporwave();
        }
        activeSet.add("vaporwave");
        break;
      case "8d":
        if (!flags?.rotation) {
          await fm.toggleRotation(0.2);
        }
        activeSet.add("8d");
        break;
      case "karaoke":
        if (!flags?.karaoke) {
          await fm.toggleKaraoke();
        }
        activeSet.add("karaoke");
        break;
      case "lowpass":
        if (!flags?.lowPass) {
          await fm.toggleLowPass();
        }
        activeSet.add("lowpass");
        break;
      case "tremolo":
        if (!flags?.tremolo) {
          await fm.toggleTremolo();
        }
        activeSet.add("tremolo");
        break;
      case "vibrato":
        if (!flags?.vibrato) {
          await fm.toggleVibrato();
        }
        activeSet.add("vibrato");
        break;
      case "normalize": {
        const dspx = fm.lavalinkLavaDspxPlugin;
        if (!dspx || typeof dspx.toggleNormalization !== "function") {
          throw new Error("Audio normalization requires the lavadspx plugin on Lavalink.");
        }
        if (!flags?.lavalinkLavaDspxPlugin?.normalization) {
          try {
            await dspx.toggleNormalization(0.75, true);
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            throw new Error(
              /lavadspx|normalization/i.test(msg)
                ? "Audio normalization requires the lavadspx plugin on the connected Lavalink node."
                : msg
            );
          }
        }
        activeSet.add("normalize");
        break;
      }
      case "echo": {
        const dspx = fm.lavalinkLavaDspxPlugin;
        if (!dspx || typeof dspx.toggleEcho !== "function") {
          throw new Error("Echo filter requires the lavadspx plugin on Lavalink.");
        }
        if (!flags?.lavalinkLavaDspxPlugin?.echo) {
          try {
            await dspx.toggleEcho(0.4, 0.5);
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            throw new Error(
              /lavadspx|echo/i.test(msg)
                ? "Echo filter requires the lavadspx plugin on the connected Lavalink node."
                : msg
            );
          }
        }
        activeSet.add("echo");
        break;
      }
    }
  }

  private async disableFilterPreset(
    player: Player,
    guildId: string,
    preset: FilterPreset,
    activeSet: Set<FilterPreset>
  ): Promise<void> {
    if (EQ_PRESET_MAP[preset]) {
      await player.filterManager.clearEQ();
      this.eqBandsMap.delete(guildId);
      activeSet.delete(preset);
      return;
    }

    const fm = player.filterManager;
    const flags = fm.filters;
    switch (preset) {
      case "none":
        break;
      case "nightcore":
        if (flags?.nightcore) await fm.toggleNightcore();
        activeSet.delete("nightcore");
        break;
      case "vaporwave":
        if (flags?.vaporwave) await fm.toggleVaporwave();
        activeSet.delete("vaporwave");
        break;
      case "8d":
        if (flags?.rotation) await fm.toggleRotation(0.2);
        activeSet.delete("8d");
        break;
      case "karaoke":
        if (flags?.karaoke) await fm.toggleKaraoke();
        activeSet.delete("karaoke");
        break;
      case "lowpass":
        if (flags?.lowPass) await fm.toggleLowPass();
        activeSet.delete("lowpass");
        break;
      case "tremolo":
        if (flags?.tremolo) await fm.toggleTremolo();
        activeSet.delete("tremolo");
        break;
      case "vibrato":
        if (flags?.vibrato) await fm.toggleVibrato();
        activeSet.delete("vibrato");
        break;
      case "normalize":
        if (
          flags?.lavalinkLavaDspxPlugin?.normalization &&
          typeof fm.lavalinkLavaDspxPlugin?.toggleNormalization === "function"
        ) {
          await fm.lavalinkLavaDspxPlugin.toggleNormalization(0.75, true).catch(() => {});
        }
        activeSet.delete("normalize");
        break;
      case "echo":
        if (
          flags?.lavalinkLavaDspxPlugin?.echo &&
          typeof fm.lavalinkLavaDspxPlugin?.toggleEcho === "function"
        ) {
          await fm.lavalinkLavaDspxPlugin.toggleEcho(0.4, 0.5).catch(() => {});
        }
        activeSet.delete("echo");
        break;
    }
  }

  async applyFilter(
    guildId: string,
    preset: FilterPreset,
    opts?: { stack?: boolean }
  ): Promise<FilterPreset> {
    if (preset === "none") {
      await this.clearFilters(guildId);
      return "none";
    }
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");

    const activeSet = opts?.stack ? this.getActiveFilterSet(guildId) : new Set<FilterPreset>();
    if (!opts?.stack) {
      await player.filterManager.resetFilters();
      if (typeof player.filterManager.clearEQ === "function") {
        await player.filterManager.clearEQ().catch(() => {});
      }
      this.timescales.delete(guildId);
      this.eqBandsMap.delete(guildId);
      this.audioOutputMap.set(guildId, "stereo");
      this.activeFilterSets.set(guildId, activeSet);
    }

    await this.enableFilterPreset(player, guildId, preset, activeSet);
    this.syncPrimaryActiveFilter(guildId);
    this.emitStateChange(guildId);
    return preset;
  }

  async toggleFilter(guildId: string, preset: FilterPreset): Promise<FilterPreset[]> {
    if (preset === "none") {
      await this.clearFilters(guildId);
      return [];
    }
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");

    const activeSet = this.getActiveFilterSet(guildId);
    if (activeSet.has(preset)) {
      await this.disableFilterPreset(player, guildId, preset, activeSet);
    } else {
      await this.enableFilterPreset(player, guildId, preset, activeSet);
    }
    this.syncPrimaryActiveFilter(guildId);
    this.emitStateChange(guildId);
    return [...activeSet];
  }

  async setEqualizerBands(
    guildId: string,
    bands: EqualizerBandDTO[]
  ): Promise<EqualizerBandDTO[]> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");

    const sanitized: { band: number; gain: number }[] = [];
    const seenBands = new Set<number>();
    for (const entry of bands) {
      const band = Math.round(entry.band);
      if (!Number.isInteger(band) || band < 0 || band > 14 || !Number.isFinite(entry.gain)) {
        continue;
      }
      if (seenBands.has(band)) continue;
      seenBands.add(band);
      sanitized.push({
        band,
        gain: Math.round(Math.max(-0.25, Math.min(1.0, entry.gain)) * 1000) / 1000,
      });
    }
    if (sanitized.length === 0) {
      throw new Error("Provide at least one valid equalizer band (0-14).");
    }

    const base = this.eqBandsMap.get(guildId) ?? this.normalizeFullEqBands([]);
    const merged = base.map((b) => ({ band: b.band, gain: b.gain }));
    for (const s of sanitized) {
      merged[s.band] = { band: s.band, gain: s.gain };
    }

    await player.filterManager.setEQ(sanitized);
    this.eqBandsMap.set(guildId, merged);

    const activeSet = this.activeFilterSets.get(guildId);
    if (activeSet) {
      for (const existing of [...activeSet]) {
        if (EQ_PRESET_MAP[existing]) activeSet.delete(existing);
      }
    }
    this.syncPrimaryActiveFilter(guildId);
    this.emitStateChange(guildId);
    return merged;
  }

  async setAudioOutput(guildId: string, output: AudioOutputMode): Promise<AudioOutputMode> {
    if (!VALID_AUDIO_OUTPUTS.has(output)) {
      throw new Error("Audio output must be one of: stereo, mono, left, right.");
    }
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    await player.filterManager.setAudioOutput(output);
    this.audioOutputMap.set(guildId, output);
    this.emitStateChange(guildId);
    return output;
  }

  async clearFilters(guildId: string): Promise<void> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");
    await player.filterManager.resetFilters();
    if (typeof player.filterManager.clearEQ === "function") {
      await player.filterManager.clearEQ().catch(() => {});
    }
    this.timescales.delete(guildId);
    this.activeFilterSets.delete(guildId);
    this.eqBandsMap.delete(guildId);
    this.audioOutputMap.set(guildId, "stereo");
    this.activeFilters.set(guildId, "none");
    this.emitStateChange(guildId);
  }

  async setTimescale(
    guildId: string,
    opts: { speed?: number; pitch?: number }
  ): Promise<{ speed: number; pitch: number }> {
    const player = this.getPlayer(guildId);
    if (!player) throw new Error("No active player in this server.");

    const clampFactor = (v: number) => Math.round(Math.max(0.5, Math.min(2.0, v)) * 100) / 100;
    const prev = this.timescales.get(guildId) ?? { speed: 1, pitch: 1 };
    const next = {
      speed: typeof opts.speed === "number" && Number.isFinite(opts.speed) ? clampFactor(opts.speed) : prev.speed,
      pitch: typeof opts.pitch === "number" && Number.isFinite(opts.pitch) ? clampFactor(opts.pitch) : prev.pitch,
    };

    await player.filterManager.setSpeed(next.speed);
    await player.filterManager.setPitch(next.pitch);
    this.timescales.set(guildId, next);
    // setSpeed/setPitch override nightcore & vaporwave while preserving stacked EQ/DSP filters
    const activeSet = this.activeFilterSets.get(guildId);
    if (activeSet) {
      activeSet.delete("nightcore");
      activeSet.delete("vaporwave");
    }
    this.syncPrimaryActiveFilter(guildId);
    this.emitStateChange(guildId);
    return next;
  }

  getSleepTimer(guildId: string): SleepTimerDTO | null {
    const entry = this.sleepTimers.get(guildId);
    if (!entry) return null;
    return {
      mode: entry.mode,
      action: entry.action,
      endsAt: entry.endsAt,
      setBy: entry.setBy,
    };
  }

  clearSleepTimer(guildId: string): void {
    const entry = this.sleepTimers.get(guildId);
    if (entry?.timer) {
      clearTimeout(entry.timer);
    }
    this.sleepTimers.delete(guildId);
  }

  private async executeSleepTimer(guildId: string): Promise<void> {
    const entry = this.sleepTimers.get(guildId);
    if (!entry) return;
    const action = entry.action;
    this.clearSleepTimer(guildId);

    const player = this.getPlayer(guildId);
    if (!player) {
      this.emitStateChange(guildId);
      return;
    }

    if (action === "disconnect") {
      this.onGuildToast(guildId, "info", "Sleep timer ended - disconnected from voice.");
      this.onVoiceStatus(guildId, "Sleep timer ended - disconnected from voice channel.");
      await player.destroy("Sleep timer ended").catch(() => {});
      this.emitStateChange(guildId);
      return;
    }

    if (!player.paused) {
      await player.pause().catch(() => {});
    }
    this.onGuildToast(guildId, "info", "Sleep timer ended - playback paused.");
    this.onVoiceStatus(guildId, "Sleep timer ended - playback paused.");
    this.emitStateChange(guildId);
  }

  setSleepTimer(
    guildId: string,
    opts: {
      mode: SleepTimerMode | "off";
      minutes?: number;
      action?: SleepTimerAction;
      setBy?: string | null;
    }
  ): SleepTimerDTO | null {
    this.clearSleepTimer(guildId);
    this.pendingSleepPause.delete(guildId);

    if (opts.mode === "off") {
      this.emitStateChange(guildId);
      return null;
    }

    const player = this.getPlayer(guildId);
    if (!player) {
      throw new Error("Nothing is playing right now.");
    }

    const action: SleepTimerAction = opts.action === "disconnect" ? "disconnect" : "pause";
    const setBy = opts.setBy ?? null;

    if (opts.mode === "end_of_track") {
      this.sleepTimers.set(guildId, {
        mode: "end_of_track",
        action,
        endsAt: null,
        setBy,
      });
      this.emitStateChange(guildId);
      return this.getSleepTimer(guildId);
    }

    const clampedMinutes = Math.max(
      1,
      Math.min(480, Math.round(typeof opts.minutes === "number" && Number.isFinite(opts.minutes) ? opts.minutes : 30))
    );
    const delayMs = clampedMinutes * 60_000;
    const endsAt = Date.now() + delayMs;
    const timer = setTimeout(() => {
      void this.executeSleepTimer(guildId);
    }, delayMs);

    this.sleepTimers.set(guildId, {
      mode: "duration",
      action,
      endsAt,
      setBy,
      timer,
    });
    this.emitStateChange(guildId);
    return this.getSleepTimer(guildId);
  }

  async clearEffects(guildId: string): Promise<void> {
    await this.clearFilters(guildId);
  }

  private async handleAutoplay(player: Player, lastPlayedTrack: Track): Promise<void> {
    if (!this.isAutoplayEnabled(player.guildId)) return;
    if (this.getRepeatMode(player.guildId) === "queue") return;
    if (this.stuckRecoveries.get(player.guildId)?.recovering) return;
    if (this.autoPausedByEmptyVc.has(player.guildId) || player.paused) return;
    if (!lastPlayedTrack?.info?.title) return;
    if (
      lastPlayedTrack.info.isStream ||
      isSpecialTrackFlag(lastPlayedTrack, "isRadio") ||
      isSpecialTrackFlag(lastPlayedTrack, "isTts")
    ) {
      return;
    }

    try {
      const excludedIds = new Set<string>([lastPlayedTrack.info.identifier]);
      for (const prev of player.queue.previous.slice(0, 20)) {
        if (prev.info.identifier) excludedIds.add(prev.info.identifier);
      }
      for (const qTrack of player.queue.tracks) {
        if (qTrack.info.identifier) excludedIds.add(qTrack.info.identifier);
      }

      const mood = this.getAutoplayMood(player.guildId);
      const botRequester = this.client.user ? userToRequester(this.client.user) : undefined;
      const listeners = this.getVoiceListenerIds(player.guildId);
      const candidates = await this.getAutoplayCandidates(
        trackToDTO(lastPlayedTrack),
        mood,
        excludedIds,
        botRequester,
        8,
        listeners
      );
      const finalCandidates = this.filterAutoplayCandidates(player.guildId, candidates);
      if (finalCandidates.length > 0) {
        await player.queue.add(finalCandidates);
        await player.queue.utils.save();
      }
    } catch (error) {
      console.warn(`[Autoplay] Failed for guild ${player.guildId}:`, error);
    }
  }

  getVoiceListenerBreakdown(
    guildId: string,
    overrideVcId?: string | null
  ): {
    vcId: string | null;
    totalInVc: number;
    humans: number;
    bots: number;
    deafenedHumans: number;
    eligibleHumans: number;
  } {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) {
      return { vcId: null, totalInVc: 0, humans: 0, bots: 0, deafenedHumans: 0, eligibleHumans: 0 };
    }
    const player = this.getPlayer(guildId);
    const vcId =
      overrideVcId ?? guild.members.me?.voice.channelId ?? player?.voiceChannelId ?? null;
    if (!vcId) {
      return { vcId: null, totalInVc: 0, humans: 0, bots: 0, deafenedHumans: 0, eligibleHumans: 0 };
    }
    const vc = guild.channels.cache.get(vcId);
    if (!vc || !vc.isVoiceBased()) {
      return { vcId, totalInVc: 0, humans: 0, bots: 0, deafenedHumans: 0, eligibleHumans: 0 };
    }
    const settings = this.db.getGuildSettings(guildId);
    let totalInVc = 0;
    let humans = 0;
    let bots = 0;
    let deafenedHumans = 0;
    let eligibleHumans = 0;
    for (const m of vc.members.values()) {
      totalInVc += 1;
      if (m.user.bot) {
        bots += 1;
        continue;
      }
      humans += 1;
      const isDeaf = Boolean(m.voice.deaf || m.voice.selfDeaf || m.voice.serverDeaf);
      if (isDeaf) {
        deafenedHumans += 1;
        if (settings.ignoreDeafenedListeners) continue;
      }
      eligibleHumans += 1;
    }
    return { vcId, totalInVc, humans, bots, deafenedHumans, eligibleHumans };
  }

  getHumanListenerCount(guildId: string, overrideVcId?: string | null): number {
    return this.getVoiceListenerBreakdown(guildId, overrideVcId).eligibleHumans;
  }

  clearEmptyVcTimer(guildId: string): void {
    const existing = this.emptyVcPauseTimers.get(guildId);
    if (existing) {
      clearTimeout(existing);
      this.emptyVcPauseTimers.delete(guildId);
    }
    this.emptyVcPauseAt.delete(guildId);
  }

  clearEmptyVcDisconnectTimer(guildId: string): void {
    const existing = this.emptyVcDisconnectTimers.get(guildId);
    if (existing) {
      clearTimeout(existing);
      this.emptyVcDisconnectTimers.delete(guildId);
    }
  }

  scheduleEmptyVcDisconnect(guildId: string): void {
    this.clearEmptyVcDisconnectTimer(guildId);
    const settings = this.db.getGuildSettings(guildId);
    if (settings.stay247 || !settings.pauseOnEmpty || settings.emptyVcDisconnectMinutes <= 0) {
      return;
    }

    const mins = settings.emptyVcDisconnectMinutes;
    const timer = setTimeout(async () => {
      this.emptyVcDisconnectTimers.delete(guildId);
      const currentSettings = this.db.getGuildSettings(guildId);
      if (
        currentSettings.stay247 ||
        !currentSettings.pauseOnEmpty ||
        currentSettings.emptyVcDisconnectMinutes <= 0
      ) {
        return;
      }
      const currentPlayer = this.getPlayer(guildId);
      if (!currentPlayer) return;
      if (this.getHumanListenerCount(guildId) > 0) return;
      if (!currentPlayer.paused && currentPlayer.queue.current) return;

      this.onVoiceStatus(
        guildId,
        `Disconnected from voice channel after ${mins}m of empty voice chat.`
      );
      await currentPlayer
        .destroy("Extended empty voice channel auto-pause timeout")
        .catch(() => {});
      this.onStateChange(guildId);
    }, mins * 60 * 1000);

    this.emptyVcDisconnectTimers.set(guildId, timer);
  }

  private async pauseForEmptyVoice(guildId: string, overrideVcId?: string | null): Promise<void> {
    this.clearEmptyVcTimer(guildId);
    const player = this.getPlayer(guildId);
    if (!player || !player.queue.current) {
      this.scheduleInactivityCheck(guildId);
      return;
    }

    const settings = this.db.getGuildSettings(guildId);
    if (!settings.pauseOnEmpty) {
      this.scheduleInactivityCheck(guildId);
      return;
    }

    if (this.getHumanListenerCount(guildId, overrideVcId) > 0) {
      return;
    }

    if (!player.paused) {
      const wasPlaying = Boolean(player.playing);
      this.autoPausedByEmptyVc.add(guildId);
      try {
        await player.pause();
      } catch (err) {
        this.autoPausedByEmptyVc.delete(guildId);
        // lavalink-client sets player.paused/playing optimistically before awaiting updatePlayer;
        // restore local flags so Lavalink audio and future empty-VC checks remain in sync.
        player.paused = false;
        player.playing = wasPlaying;
        console.warn(`[Music] Failed to auto-pause empty VC in guild ${guildId}:`, err);
        this.emitStateChange(guildId);
        return;
      }

      // Guard against a listener rejoining or manual resume/stop while player.pause() was in flight.
      const currentPlayer = this.getPlayer(guildId);
      if (
        !currentPlayer ||
        currentPlayer !== player ||
        !this.autoPausedByEmptyVc.has(guildId) ||
        !currentPlayer.paused ||
        this.getHumanListenerCount(guildId, overrideVcId) > 0
      ) {
        if (
          currentPlayer === player &&
          currentPlayer.paused &&
          currentPlayer.queue.current &&
          this.getHumanListenerCount(guildId, overrideVcId) > 0
        ) {
          this.autoPausedByEmptyVc.delete(guildId);
          void currentPlayer.resume().catch((resumeErr) => {
            console.warn(
              `[Music] Failed to resume after empty-VC rejoin race in guild ${guildId}:`,
              resumeErr
            );
          });
        }
        console.log(
          `[Music] Aborted empty-VC pause in guild ${guildId} (state changed while pause was in flight).`
        );
        return;
      }

      console.log(
        `[Music] Auto-paused empty VC in guild ${guildId} (vc=${overrideVcId ?? player.voiceChannelId ?? "unknown"}).`
      );
      this.scheduleEmptyVcDisconnect(guildId);
      const disconnectNote =
        !settings.stay247 && settings.emptyVcDisconnectMinutes > 0
          ? ` (disconnects in ${settings.emptyVcDisconnectMinutes}m if nobody joins)`
          : "";
      this.onGuildToast(
        guildId,
        "info",
        "Paused playback - voice channel is empty."
      );
      this.onVoiceStatus(
        guildId,
        `Voice channel is empty - playback paused. Will automatically resume when someone joins${disconnectNote}.`
      );
      this.emitStateChange(guildId);
    }
  }

  handleVoiceChannelEmpty(guildId: string, overrideVcId?: string | null): void {
    const player = this.getPlayer(guildId);
    if (!player) return;

    if (this.getHumanListenerCount(guildId, overrideVcId) > 0) {
      return;
    }

    const settings = this.db.getGuildSettings(guildId);
    if (settings.pauseOnEmpty && player.queue.current) {
      this.clearInactivityTimer(guildId);

      if (player.paused) {
        this.scheduleEmptyVcDisconnect(guildId);
        this.emitStateChange(guildId);
        return;
      }

      if (this.emptyVcPauseTimers.has(guildId)) {
        return;
      }

      const delaySec = Math.max(
        0,
        Math.min(300, Math.round(settings.pauseOnEmptySeconds ?? 0))
      );
      if (delaySec <= 0) {
        void this.pauseForEmptyVoice(guildId, overrideVcId);
      } else {
        const pauseAt = Date.now() + delaySec * 1000;
        this.emptyVcPauseAt.set(guildId, pauseAt);
        const timer = setTimeout(() => {
          this.emptyVcPauseTimers.delete(guildId);
          this.emptyVcPauseAt.delete(guildId);
          void this.pauseForEmptyVoice(guildId);
        }, delaySec * 1000);
        this.emptyVcPauseTimers.set(guildId, timer);
        const label = formatEmptyDelayLabel(delaySec);
        this.onGuildToast(
          guildId,
          "info",
          `Voice channel is empty - pausing in ${label}.`
        );
        this.onVoiceStatus(
          guildId,
          `Voice channel is empty - pausing playback in ${label}.`
        );
        this.emitStateChange(guildId);
      }
      return;
    }

    this.clearEmptyVcTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.scheduleInactivityCheck(guildId);
  }

  handleVoiceChannelOccupied(guildId: string): void {
    this.clearInactivityTimer(guildId);
    this.clearEmptyVcDisconnectTimer(guildId);
    const hadCountdown = this.emptyVcPauseTimers.has(guildId);
    this.clearEmptyVcTimer(guildId);

    const player = this.getPlayer(guildId);
    if (!player) return;

    const wasAutoPaused = this.autoPausedByEmptyVc.has(guildId);
    const heldTrack = this.pausedEmptyVcTracks.get(guildId);
    this.autoPausedByEmptyVc.delete(guildId);
    this.pausedEmptyVcTracks.delete(guildId);

    if (wasAutoPaused && player.paused && (player.queue.current || heldTrack)) {
      const resumeOp = heldTrack
        ? player.play({
            clientTrack: heldTrack.track,
            position:
              heldTrack.position > 0 &&
              heldTrack.track.info?.isSeekable &&
              !heldTrack.track.info?.isStream
                ? heldTrack.position
                : undefined,
            paused: false,
            noReplace: false,
          })
        : player.resume();
      void resumeOp
        .then(() => {
          console.log(
            `[Music] Auto-resumed playback in guild ${guildId} (listener joined VC${heldTrack ? `, restored held track at ${heldTrack.position}ms` : ""}).`
          );
          this.onGuildToast(
            guildId,
            "info",
            "Resumed playback - listener joined voice channel."
          );
          this.onVoiceStatus(
            guildId,
            "Listener joined voice channel - resumed playback."
          );
          this.emitStateChange(guildId);
        })
        .catch((err: unknown) => {
          // lavalink-client sets player.paused = false optimistically before awaiting updatePlayer;
          // restore paused state and flag if resume fails so playback state stays consistent.
          player.paused = true;
          player.playing = false;
          this.autoPausedByEmptyVc.add(guildId);
          if (heldTrack) {
            this.pausedEmptyVcTracks.set(guildId, heldTrack);
          }
          console.warn(`[Music] Failed to auto-resume occupied VC in guild ${guildId}:`, err);
          this.emitStateChange(guildId);
        });
      return;
    }

    if (hadCountdown) {
      console.log(`[Music] Cancelled empty-VC pause countdown in guild ${guildId} (listener joined VC).`);
    }
    if (hadCountdown || wasAutoPaused) {
      this.emitStateChange(guildId);
    }
  }

  onGuildSettingsUpdated(guildId: string): void {
    const settings = this.db.getGuildSettings(guildId);
    if (settings.stay247 || settings.emptyVcDisconnectMinutes <= 0) {
      this.clearEmptyVcDisconnectTimer(guildId);
    }
    if (settings.stay247) {
      this.clearInactivityTimer(guildId);
    }
    void this.syncSponsorBlockForGuild(guildId).catch(() => {});

    const player = this.getPlayer(guildId);
    if (!player) return;

    const humans = this.getHumanListenerCount(guildId);
    if (humans === 0) {
      if (settings.pauseOnEmpty && player.queue.current) {
        this.clearInactivityTimer(guildId);
        if (!player.paused) {
          this.clearEmptyVcTimer(guildId);
          this.handleVoiceChannelEmpty(guildId);
        } else {
          this.scheduleEmptyVcDisconnect(guildId);
          this.emitStateChange(guildId);
        }
      } else {
        this.clearEmptyVcTimer(guildId);
        this.clearEmptyVcDisconnectTimer(guildId);
        this.autoPausedByEmptyVc.delete(guildId);
        this.pausedEmptyVcTracks.delete(guildId);
        this.scheduleInactivityCheck(guildId);
      }
    } else {
      this.handleVoiceChannelOccupied(guildId);
    }
  }

  scheduleInactivityCheck(guildId: string): void {
    this.clearInactivityTimer(guildId);
    const settings = this.db.getGuildSettings(guildId);
    if (settings.stay247) return;

    const player = this.getPlayer(guildId);
    if (!player) return;

    if (settings.pauseOnEmpty && player.queue.current) {
      return;
    }

    const humanListeners = this.getHumanListenerCount(guildId);
    const isIdle = !player.playing && !player.queue.current && player.queue.tracks.length === 0;
    if (humanListeners > 0 && !isIdle) return;

    const timer = setTimeout(async () => {
      this.inactivityTimers.delete(guildId);
      const currentSettings = this.db.getGuildSettings(guildId);
      if (currentSettings.stay247) return;
      const currentPlayer = this.getPlayer(guildId);
      if (!currentPlayer) return;
      if (currentSettings.pauseOnEmpty && currentPlayer.queue.current) return;

      const currentHumans = this.getHumanListenerCount(guildId);
      const stillIdle =
        !currentPlayer.playing &&
        !currentPlayer.queue.current &&
        currentPlayer.queue.tracks.length === 0;

      if (currentHumans === 0 || stillIdle) {
        await currentPlayer.destroy("Inactivity timeout").catch(() => {});
        this.onStateChange(guildId);
      }
    }, INACTIVITY_TIMEOUT_MS);

    this.inactivityTimers.set(guildId, timer);
  }

  clearInactivityTimer(guildId: string): void {
    const existing = this.inactivityTimers.get(guildId);
    if (existing) {
      clearTimeout(existing);
      this.inactivityTimers.delete(guildId);
    }
  }

  isPrivileged(guildId: string, userId: string): boolean {
    if ((config.ownerUserId && config.ownerUserId === userId) || this.botOwnerChecker?.(userId)) {
      return true;
    }
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return false;
    if (guild.ownerId === userId) return true;

    const member = guild.members.cache.get(userId);
    if (!member) return false;

    if (
      member.permissions.has(PermissionsBitField.Flags.Administrator) ||
      member.permissions.has(PermissionsBitField.Flags.ManageGuild)
    ) {
      return true;
    }

    const settings = this.db.getGuildSettings(guildId);
    if ((settings.adminRoleIds ?? []).some((roleId) => member.roles.cache.has(roleId))) {
      return true;
    }
    if (settings.djRoleId && member.roles.cache.has(settings.djRoleId)) {
      return true;
    }

    const player = this.getPlayer(guildId);
    if (player?.voiceChannelId) {
      const vc = guild.channels.cache.get(player.voiceChannelId);
      if (vc && vc.isVoiceBased()) {
        const humans = vc.members.filter((m) => !m.user.bot);
        if (humans.size <= 1 && humans.has(userId)) {
          return true;
        }
      }
    } else if (member.voice.channelId) {
      const vc = member.voice.channel;
      if (vc && vc.members.filter((m) => !m.user.bot).size <= 1) {
        return true;
      }
    }

    return false;
  }

  private clearAllVoteActions(guildId: string): void {
    this.voteSkips.delete(guildId);
    this.voteActionVoters.delete(guildId);
  }

  private clearVoteAction(guildId: string, action: VoteActionType): void {
    if (action === "skip") {
      this.voteSkips.delete(guildId);
    }
    const perGuild = this.voteActionVoters.get(guildId);
    if (perGuild) {
      perGuild.delete(action);
      if (perGuild.size === 0) {
        this.voteActionVoters.delete(guildId);
      }
    }
  }

  private getVoteActionSet(guildId: string, action: VoteActionType): Set<string> | undefined {
    if (action === "skip") {
      const legacy = this.voteSkips.get(guildId);
      const modern = this.voteActionVoters.get(guildId)?.get("skip");
      if (legacy && modern) {
        for (const id of legacy) modern.add(id);
        this.voteSkips.delete(guildId);
        return modern;
      }
      return modern ?? legacy;
    }
    return this.voteActionVoters.get(guildId)?.get(action);
  }

  clearVoteSkip(guildId: string): void {
    this.clearVoteAction(guildId, "skip");
  }

  getVoteSkipState(guildId: string, listeners?: ListenerDTO[]): VoteSkipStateDTO {
    const settings = this.db.getGuildSettings(guildId);
    const activeListeners = listeners ?? this.getActiveListeners(guildId);
    const eligible = settings.ignoreDeafenedListeners
      ? activeListeners.filter((l) => !l.deafened)
      : activeListeners;
    const eligibleIds = new Set(eligible.map((l) => l.id));
    const currentSet = this.getVoteActionSet(guildId, "skip");
    if (currentSet) {
      for (const id of [...currentSet]) {
        if (!eligibleIds.has(id)) currentSet.delete(id);
      }
      if (currentSet.size === 0) {
        this.clearVoteAction(guildId, "skip");
      }
    }
    const voters = currentSet ? [...currentSet] : [];
    const pct = Math.max(10, Math.min(100, settings.voteSkipPercent || 50));
    const required = Math.max(1, Math.ceil((Math.max(1, eligible.length) * pct) / 100));
    return {
      enabled: settings.voteSkipEnabled,
      active: settings.voteSkipEnabled && voters.length > 0,
      voters,
      required,
      thresholdPercent: pct,
    };
  }

  async castVoteAction(
    guildId: string,
    userId: string,
    action: VoteActionType
  ): Promise<{ passed: boolean; voters: number; required: number; alreadyVoted: boolean }> {
    const player = this.getPlayer(guildId);
    if (!player || !player.queue.current) {
      throw new Error("Nothing is currently playing.");
    }
    const settings = this.db.getGuildSettings(guildId);
    if (!settings.voteSkipEnabled) {
      throw new Error("Vote controls are not enabled on this server (DJ role required).");
    }
    const listeners = this.getActiveListeners(guildId);
    const listener = listeners.find((l) => l.id === userId);
    if (!listener) {
      throw new Error("You must be in the bot's voice channel to vote.");
    }
    if (settings.ignoreDeafenedListeners && listener.deafened) {
      throw new Error(
        "Deafened listeners cannot vote while Ignore Deafened Listeners is enabled."
      );
    }

    let perGuild = this.voteActionVoters.get(guildId);
    if (!perGuild) {
      perGuild = new Map<VoteActionType, Set<string>>();
      this.voteActionVoters.set(guildId, perGuild);
    }
    let set = this.getVoteActionSet(guildId, action);
    if (!set) {
      set = new Set<string>();
    }
    perGuild.set(action, set);

    const eligible = settings.ignoreDeafenedListeners
      ? listeners.filter((l) => !l.deafened)
      : listeners;
    const eligibleIds = new Set(eligible.map((l) => l.id));
    for (const id of [...set]) {
      if (!eligibleIds.has(id)) set.delete(id);
    }

    const alreadyVoted = set.has(userId);
    set.add(userId);

    const pct = Math.max(10, Math.min(100, settings.voteSkipPercent || 50));
    const required = Math.max(1, Math.ceil((Math.max(1, eligible.length) * pct) / 100));
    const voters = set.size;

    if (voters >= required) {
      this.clearVoteAction(guildId, action);
      switch (action) {
        case "skip":
          await this.skip(guildId, 1);
          break;
        case "pause":
          await this.togglePause(guildId);
          break;
        case "stop":
          await this.dismissQueue(guildId);
          break;
        case "loop": {
          const cur = this.getRepeatMode(guildId);
          const next: RepeatModeType = cur === "off" ? "queue" : cur === "queue" ? "track" : "off";
          await this.setRepeatMode(guildId, next);
          break;
        }
      }
      return { passed: true, voters, required, alreadyVoted };
    }

    this.emitStateChange(guildId);
    return { passed: false, voters, required, alreadyVoted };
  }

  async castVoteSkip(
    guildId: string,
    userId: string
  ): Promise<{ skipped: boolean; voters: number; required: number; alreadyVoted: boolean }> {
    const res = await this.castVoteAction(guildId, userId, "skip");
    return {
      skipped: res.passed,
      voters: res.voters,
      required: res.required,
      alreadyVoted: res.alreadyVoted,
    };
  }

  private getActiveListeners(guildId: string): ListenerDTO[] {
    const guild = this.client.guilds.cache.get(guildId);
    const player = this.getPlayer(guildId);
    if (!player) return [];
    const vcId = guild?.members.me?.voice.channelId ?? player.voiceChannelId ?? null;
    const vc = vcId ? guild?.channels.cache.get(vcId) : null;
    if (!vc || !vc.isVoiceBased()) return [];
    return vc.members
      .filter((member) => !member.user.bot)
      .map((member) => ({
        id: member.id,
        username: member.displayName || member.user.globalName || member.user.username,
        avatarUrl: member.user.displayAvatarURL({ size: 64 }),
        deafened: Boolean(member.voice.deaf || member.voice.selfDeaf || member.voice.serverDeaf),
      }));
  }

  serializePlayer(guildId: string, userId?: string): PlayerStateDTO {
    const guild = this.client.guilds.cache.get(guildId);
    const player = this.getPlayer(guildId);
    const settings = this.db.getGuildSettings(guildId);

    const vcId = player?.voiceChannelId ?? null;
    const vc = vcId ? guild?.channels.cache.get(vcId) : null;
    const listeners = this.getActiveListeners(guildId);
    const voteSkip = this.getVoteSkipState(guildId, listeners);
    const savedSnapshot = !player || (!player.queue.current && player.queue.tracks.length === 0)
      ? this.db.getQueueSnapshot(guildId)
      : null;
    const savedCount = savedSnapshot
      ? (savedSnapshot.current ? 1 : 0) + savedSnapshot.queue.length + savedSnapshot.previous.length
      : 0;

    if (!player) {
      return {
        guildId,
        guildName: guild?.name || "Unknown Server",
        queueName: null,
        voiceChannelId: null,
        voiceChannelName: null,
        connected: false,
        playing: false,
        paused: false,
        autoPausedEmptyVc: false,
        emptyVcPauseAt: null,
        position: 0,
        volume: settings.defaultVolume,
        repeatMode: "off",
        autoplay: this.isAutoplayEnabled(guildId),
        autoplayMood: this.getAutoplayMood(guildId),
        activeFilter: "none",
        activeFilters: [],
        eqBands: [],
        audioOutput: "stereo",
        currentChapter: null,
        chapters: [],
        sponsorBlockEnabled: Boolean(settings.sponsorBlockEnabled),
        sleepTimer: null,
        voteSkip,
        hasSavedSession: savedCount > 0,
        savedSessionCount: savedCount,
        current: null,
        queue: [],
        previous: [],
        listeners: [],
        isPrivileged: userId ? this.isPrivileged(guildId, userId) : false,
        updatedAt: Date.now(),
      };
    }

    const position = this.getEffectivePosition(guildId, player);

    return {
      guildId,
      guildName: guild?.name || "Unknown Server",
      queueName:
        this.queueNames.get(guildId) ??
        (player.queue.current ? player.queue.current.info.title : null),
      voiceChannelId: vcId,
      voiceChannelName: vc?.name ?? null,
      connected: Boolean(
        player.connected || player.voiceChannelId || player.playing || player.queue.current
      ),
      playing: Boolean(player.playing),
      paused: Boolean(player.paused),
      autoPausedEmptyVc: Boolean(player.paused && this.autoPausedByEmptyVc.has(guildId)),
      emptyVcPauseAt: this.emptyVcPauseAt.get(guildId) ?? null,
      position,
      volume: this.getUiVolume(guildId),
      repeatMode: this.getRepeatMode(guildId),
      autoplay: this.isAutoplayEnabled(guildId),
      autoplayMood: this.getAutoplayMood(guildId),
      activeFilter: this.activeFilters.get(guildId) ?? "none",
      activeFilters: [...(this.activeFilterSets.get(guildId) ?? [])],
      eqBands: this.eqBandsMap.get(guildId) ?? [],
      audioOutput: this.audioOutputMap.get(guildId) ?? "stereo",
      currentChapter: this.guildCurrentChapter.get(guildId) ?? null,
      chapters: this.guildChapters.get(guildId) ?? [],
      sponsorBlockEnabled: Boolean(settings.sponsorBlockEnabled),
      sleepTimer: this.getSleepTimer(guildId),
      voteSkip,
      hasSavedSession: savedCount > 0,
      savedSessionCount: savedCount,
      current: player.queue.current ? trackToDTO(player.queue.current) : null,
      queue: player.queue.tracks.map(trackToDTO),
      previous: player.queue.previous.map(trackToDTO),
      listeners,
      isPrivileged: userId ? this.isPrivileged(guildId, userId) : false,
      updatedAt: Date.now(),
    };
  }

  getDiagnosticsSnapshot(): ActivePlayerDiagnosticDTO[] {
    const results: ActivePlayerDiagnosticDTO[] = [];
    for (const player of this.manager.players.values()) {
      const guildId = player.guildId;
      const guild = this.client.guilds.cache.get(guildId);
      const settings = this.db.getGuildSettings(guildId);
      const botMemberVoiceChannelId = guild?.members.me?.voice.channelId ?? null;
      const playerVoiceChannelId = player.voiceChannelId ?? null;
      const effectiveVcId = botMemberVoiceChannelId ?? playerVoiceChannelId ?? null;
      const vc = effectiveVcId ? guild?.channels.cache.get(effectiveVcId) : null;
      const breakdown = this.getVoiceListenerBreakdown(guildId, effectiveVcId);
      const current = player.queue.current;
      let autoplayQueueLength = 0;
      for (const item of player.queue.tracks) {
        if (this.isAutoplayTrack(item)) autoplayQueueLength += 1;
      }
      results.push({
        guildId,
        guildName: guild?.name || "Unknown Server",
        playerVoiceChannelId,
        botMemberVoiceChannelId,
        voiceChannelName: vc?.name ?? null,
        connected: Boolean(
          player.connected || player.voiceChannelId || player.playing || player.queue.current
        ),
        playing: Boolean(player.playing),
        paused: Boolean(player.paused),
        autoPausedEmptyVc: Boolean(player.paused && this.autoPausedByEmptyVc.has(guildId)),
        holdingPausedTrack: this.pausedEmptyVcTracks.has(guildId),
        emptyVcPauseAt: this.emptyVcPauseAt.get(guildId) ?? null,
        hasEmptyVcTimer: this.emptyVcPauseTimers.has(guildId),
        hasEmptyVcDisconnectTimer: this.emptyVcDisconnectTimers.has(guildId),
        hasInactivityTimer: this.inactivityTimers.has(guildId),
        listeners: {
          totalInVc: breakdown.totalInVc,
          humans: breakdown.humans,
          bots: breakdown.bots,
          deafenedHumans: breakdown.deafenedHumans,
          eligibleHumans: breakdown.eligibleHumans,
        },
        currentTrack: current
          ? {
              title: current.info?.title || "Unknown Track",
              author: current.info?.author || "Unknown Artist",
              sourceName: current.info?.sourceName || "unknown",
              durationMs: current.info?.duration ?? 0,
              positionMs: this.getEffectivePosition(guildId, player),
              isStream: Boolean(current.info?.isStream),
            }
          : null,
        queueLength: player.queue.tracks.length,
        manualQueueLength: player.queue.tracks.length - autoplayQueueLength,
        autoplayQueueLength,
        previousLength: player.queue.previous.length,
        repeatMode: this.getRepeatMode(guildId),
        autoplay: this.isAutoplayEnabled(guildId),
        volume: this.getUiVolume(guildId),
        lavalinkVolume:
          typeof (player as unknown as { lavalinkVolume?: number }).lavalinkVolume === "number"
            ? (player as unknown as { lavalinkVolume: number }).lavalinkVolume
            : null,
        settings: {
          pauseOnEmpty: settings.pauseOnEmpty,
          pauseOnEmptySeconds: settings.pauseOnEmptySeconds,
          emptyVcDisconnectMinutes: settings.emptyVcDisconnectMinutes,
          ignoreDeafenedListeners: settings.ignoreDeafenedListeners,
          stay247: settings.stay247,
          autoplay: settings.autoplay,
          voiceChannelStatusEnabled: settings.voiceChannelStatusEnabled,
          sponsorBlockEnabled: settings.sponsorBlockEnabled,
        },
      });
    }
    return results;
  }

  async destroy(): Promise<void> {
    for (const guildId of [...this.inactivityTimers.keys()]) {
      this.clearInactivityTimer(guildId);
    }
    for (const guildId of [...this.emptyVcPauseTimers.keys()]) {
      this.clearEmptyVcTimer(guildId);
    }
    for (const guildId of [...this.emptyVcDisconnectTimers.keys()]) {
      this.clearEmptyVcDisconnectTimer(guildId);
    }
    for (const guildId of [...this.sleepTimers.keys()]) {
      this.clearSleepTimer(guildId);
    }
    for (const timer of this.snapshotTimers.values()) {
      clearTimeout(timer);
    }
    this.snapshotTimers.clear();
    for (const timer of this.preloadTimers.values()) {
      clearTimeout(timer);
    }
    this.preloadTimers.clear();
    this.preloadInFlight.clear();
    this.preloadPending.clear();
    this.audioCache.clear();
    // Flush active queue snapshots to SQLite before shutdown so Session Restore works after restarts
    for (const player of this.manager.players.values()) {
      this.saveQueueSnapshotNow(player.guildId);
    }
    this.pendingSleepPause.clear();
    this.voteSkips.clear();
    this.voteActionVoters.clear();
    this.activeFilterSets.clear();
    this.eqBandsMap.clear();
    this.audioOutputMap.clear();
    this.guildChapters.clear();
    this.guildCurrentChapter.clear();
    this.sponsorBlockSynced.clear();
    this.autoPausedByEmptyVc.clear();
    this.pausedEmptyVcTracks.clear();
    this.queueLoopWrapped.clear();
    this.activePlaylistNames.clear();
    for (const player of this.manager.players.values()) {
      await player.destroy("Server shutting down").catch(() => {});
    }
  }
}
