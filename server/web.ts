import { randomBytes } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import pkg from "../package.json";
import { serveStatic } from "hono/bun";
import { compress } from "hono/compress";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  OAUTH_STATE_COOKIE_NAME,
  clearGuildCacheForUser,
  clearSessionCookie,
  createSignedSessionCookie,
  fetchDiscordUser,
  fetchDiscordUserGuilds,
  getSessionFromContext,
  setSessionCookie,
} from "./auth";
import type { CadenceBot } from "./bot";
import { validateBackupBundle } from "@shared/backup";
import { RADIO_STATIONS } from "@shared/radio";
import type {
  ArtistProfileDTO,
  DailyRecommendationsDTO,
  SearchSuggestResponseDTO,
  SearchSource,
  SystemInfoDTO,
  TrackDTO,
  UserPreferencesDTO,
  WrappedPeriod,
  WrappedScope,
} from "@shared/types";
import { cleanArtistTag } from "@shared/artists";
import { isValidTimeZone } from "@shared/timezone";
import {
  checkGitHubLatestRelease,
  createInitialUpdateStatus,
  UPDATE_CHECK_TTL_MS,
  type UpdateStatusDTO,
} from "@shared/update";
import { TtlCache } from "./cache";
import { applyStoredConfig, config, VALID_SEARCH_SOURCES } from "./config";
import type { CadenceDatabase } from "./db";
import {
  clearLogs,
  formatLogsText,
  getLogCount,
  getLogSummary,
  getRecentLogs,
} from "./logger";
import { registerSetupRoutes } from "./setup";
import { renderWrappedCardPng } from "./wrapped";
import type { CadenceWsHub } from "./ws";

const DISCORD_OAUTH_AUTHORIZE = "https://discord.com/oauth2/authorize";
const DISCORD_OAUTH_TOKEN = "https://discord.com/api/v10/oauth2/token";
const PREFS_COOKIE_NAME = "cadence_prefs";
const PREFS_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const DAILY_REC_TTL_MS = 20 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_BUCKETS = 2000;
const CSP_BASE_DIRECTIVES =
  "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self' data:; connect-src 'self' ws: wss: https://discord.com https://*.discordsays.com";

interface RateLimitRule {
  id: string;
  maxRequests: number;
  matches: (path: string) => boolean;
}

const RATE_LIMIT_RULES: RateLimitRule[] = [
  { id: "setup", maxRequests: 60, matches: (p) => p === "/api/setup" || p.startsWith("/api/setup/") },
  { id: "auth", maxRequests: 60, matches: (p) => p === "/api/auth" || p.startsWith("/api/auth/") },
  { id: "artwork", maxRequests: 180, matches: (p) => p === "/api/artwork" },
];

function getClientIp(c: import("hono").Context): string {
  const cfIp = c.req.header("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return "local";
}

function writePrefsCookie(c: import("hono").Context, prefs: UserPreferencesDTO): void {
  setCookie(c, PREFS_COOKIE_NAME, JSON.stringify(prefs), {
    httpOnly: false,
    sameSite: "Lax",
    path: "/",
    maxAge: PREFS_COOKIE_MAX_AGE,
    secure: config.isSecureCookie,
  });
}

function readPrefsCookie(c: import("hono").Context): Partial<UserPreferencesDTO> | null {
  try {
    const raw = getCookie(c, PREFS_COOKIE_NAME);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as Partial<UserPreferencesDTO>;
  } catch {
    return null;
  }
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normTitleKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const ALLOWED_ARTWORK_HOSTS = new Set([
  "yt3.googleusercontent.com",
  "yt3.ggpht.com",
  "lh3.googleusercontent.com",
  "lh3.ggpht.com",
  "lh4.googleusercontent.com",
  "lh5.googleusercontent.com",
  "lh6.googleusercontent.com",
  "i.ytimg.com",
  "i9.ytimg.com",
  "img.youtube.com",
  "i.scdn.co",
  "mosaic.scdn.co",
  "image-cdn-ak.spotifycdn.com",
  "image-cdn-fa.spotifycdn.com",
  "i1.sndcdn.com",
  "cdn.discordapp.com",
  "e-cdns-images.dzcdn.net",
  "cdns-images.dzcdn.net",
  "is1-ssl.mzstatic.com",
  "f4.bcbits.com",
]);

const ALLOWED_ARTWORK_HOST_SUFFIXES = [
  ".googleusercontent.com",
  ".ggpht.com",
  ".ytimg.com",
  ".scdn.co",
  ".spotifycdn.com",
  ".sndcdn.com",
  ".discordapp.com",
  ".dzcdn.net",
  ".mzstatic.com",
  ".bcbits.com",
];

function parseAllowedArtworkUrl(raw: string, base?: URL): URL | null {
  try {
    const parsed = base ? new URL(raw, base) : new URL(raw);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      ALLOWED_ARTWORK_HOSTS.has(host) ||
      ALLOWED_ARTWORK_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function stripTrackRequester(track: TrackDTO): TrackDTO {
  if (!track.requester) return track;
  const { requester: _ignored, ...rest } = track;
  return rest;
}

export function createWebApp(
  bot: CadenceBot,
  db: CadenceDatabase,
  wsHub: CadenceWsHub
): Hono {
  const app = new Hono();
  const startedAt = Date.now();
  const webDistDir = resolve(process.cwd(), "web/dist");
  const indexHtmlPath = join(webDistDir, "index.html");
  const dailyRecCache = new TtlCache<DailyRecommendationsDTO>(DAILY_REC_TTL_MS, 200);
  const suggestCache = new TtlCache<SearchSuggestResponseDTO>(2 * 60_000, 200);
  const exploreCache = new TtlCache<TrackDTO[]>(10 * 60_000, 60);
  const artistCache = new TtlCache<ArtistProfileDTO>(10 * 60_000, 120);
  const relatedCache = new TtlCache<TrackDTO[]>(10 * 60_000, 150);
  let cachedIndexHtml: { mtimeMs: number; html: string } | null = null;
  let cachedUpdateStatus: UpdateStatusDTO = createInitialUpdateStatus(pkg.version || "1.0.0");
  let updateCheckInFlight: Promise<UpdateStatusDTO> | null = null;
  const rateBuckets = new Map<string, number[]>();
  let lastRatePruneAt = Date.now();

  const pruneRateBuckets = (now: number) => {
    const cutoff = now - RATE_LIMIT_WINDOW_MS;
    for (const [key, timestamps] of rateBuckets.entries()) {
      while (timestamps.length > 0 && timestamps[0] <= cutoff) {
        timestamps.shift();
      }
      if (timestamps.length === 0) {
        rateBuckets.delete(key);
      }
    }
    if (rateBuckets.size > RATE_LIMIT_MAX_BUCKETS) {
      const excess = rateBuckets.size - RATE_LIMIT_MAX_BUCKETS;
      let removed = 0;
      for (const key of rateBuckets.keys()) {
        rateBuckets.delete(key);
        removed++;
        if (removed >= excess) break;
      }
    }
    lastRatePruneAt = now;
  };

  const getMultiBotCount = (): number => {
    const maybeFn = (bot as { getMultiBotCount?: () => number }).getMultiBotCount;
    if (typeof maybeFn === "function") {
      try {
        const count = maybeFn.call(bot);
        if (typeof count === "number" && Number.isFinite(count)) {
          return count;
        }
      } catch {
        // Fall back to configured additional bot token count
      }
    }
    return config.additionalBotTokens.length;
  };

  const buildMeta = (
    probe?: { reachable: boolean; version: string | null },
    options?: { isBotOwner?: boolean }
  ) => ({
    ...bot.getBotMeta(probe, options),
    discordActivityEnabled: config.discordActivityEnabled,
    multiBotCount: getMultiBotCount(),
  });

  const refreshUpdateStatus = async (force = false): Promise<UpdateStatusDTO> => {
    const checkedMs = cachedUpdateStatus.checkedAt ? Date.parse(cachedUpdateStatus.checkedAt) : NaN;
    if (
      !force &&
      Number.isFinite(checkedMs) &&
      Date.now() - checkedMs < UPDATE_CHECK_TTL_MS &&
      (cachedUpdateStatus.status === "available" || cachedUpdateStatus.status === "up_to_date")
    ) {
      return { ...cachedUpdateStatus };
    }

    if (updateCheckInFlight) {
      return updateCheckInFlight;
    }

    cachedUpdateStatus = {
      ...cachedUpdateStatus,
      status: "checking",
      error: null,
    };

    const run = checkGitHubLatestRelease({
      currentVersion: pkg.version || "1.0.0",
      repo: process.env.CADENCE_UPDATE_REPO,
    })
      .then((res) => {
        cachedUpdateStatus = res;
        return { ...cachedUpdateStatus };
      })
      .finally(() => {
        if (updateCheckInFlight === run) {
          updateCheckInFlight = null;
        }
      });

    updateCheckInFlight = run;
    return run;
  };

  app.use("*", async (c, next) => {
    if (c.req.path === "/ws") {
      return next();
    }
    await next();
    if (c.res.status === 101) {
      return;
    }
    try {
      const allowActivityEmbed = config.discordActivityEnabled;
      const frameAncestors = allowActivityEmbed
        ? "frame-ancestors 'self' https://discord.com https://*.discordsays.com"
        : "frame-ancestors 'none'";
      c.header("X-Content-Type-Options", "nosniff");
      c.header("Referrer-Policy", "no-referrer");
      if (!allowActivityEmbed) {
        c.header("X-Frame-Options", "DENY");
      }
      c.header("Content-Security-Policy", `${CSP_BASE_DIRECTIVES}; ${frameAncestors}`);
      c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    } catch {
      // Ignore immutable response headers
    }
  });

  app.use("*", async (c, next) => {
    const path = c.req.path;
    const rule = RATE_LIMIT_RULES.find((r) => r.matches(path));
    if (!rule) {
      return next();
    }

    const now = Date.now();
    if (now - lastRatePruneAt >= 30_000 || rateBuckets.size >= RATE_LIMIT_MAX_BUCKETS) {
      pruneRateBuckets(now);
    }

    const bucketKey = `${rule.id}:${getClientIp(c)}`;
    const cutoff = now - RATE_LIMIT_WINDOW_MS;
    const existing = rateBuckets.get(bucketKey) ?? [];
    while (existing.length > 0 && existing[0] <= cutoff) {
      existing.shift();
    }

    if (existing.length >= rule.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing[0] + RATE_LIMIT_WINDOW_MS - now) / 1000));
      rateBuckets.delete(bucketKey);
      rateBuckets.set(bucketKey, existing);
      c.header("Retry-After", String(retryAfterSec));
      return c.json({ error: "Too many requests. Please try again shortly." }, 429);
    }

    existing.push(now);
    rateBuckets.delete(bucketKey);
    rateBuckets.set(bucketKey, existing);
    return next();
  });

  // Compress JSON APIs and static JS/CSS/HTML while skipping WebSocket upgrades and binary images
  const compressMiddleware = compress();
  app.use("*", async (c, next) => {
    const path = c.req.path;
    if (
      path === "/ws" ||
      path === "/api/artwork" ||
      path === "/api/stats/card.png" ||
      path.startsWith("/api/internal/audio-cache/")
    ) {
      return next();
    }
    return compressMiddleware(c, next);
  });

  app.on(["GET", "HEAD"], "/api/internal/audio-cache/:key", (c) => {
    const key = c.req.param("key") || "";
    const sig = c.req.query("sig") || "";
    if (!bot.music.audioCache.verifyKey(key, sig)) {
      return c.text("Forbidden", 403);
    }

    const entry = bot.music.audioCache.getEntry(key);
    if (!entry) {
      return c.text("Not Found", 404);
    }

    const total = entry.buffer.byteLength;
    const isHead = c.req.method === "HEAD";
    const baseHeaders: Record<string, string> = {
      "Accept-Ranges": "bytes",
      "Content-Type": entry.contentType,
      "Cache-Control": "private, no-store",
    };

    const rangeHeader = c.req.header("range");
    if (rangeHeader) {
      const match = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
      if (!match) {
        return new Response(null, {
          status: 416,
          headers: {
            ...baseHeaders,
            "Content-Range": `bytes */${total}`,
          },
        });
      }

      const [, startStr, endStr] = match;
      let start: number;
      let end: number;

      if (startStr === "" && endStr === "") {
        return new Response(null, {
          status: 416,
          headers: {
            ...baseHeaders,
            "Content-Range": `bytes */${total}`,
          },
        });
      } else if (startStr === "") {
        const suffix = Number.parseInt(endStr, 10);
        if (!Number.isFinite(suffix) || suffix <= 0) {
          return new Response(null, {
            status: 416,
            headers: {
              ...baseHeaders,
              "Content-Range": `bytes */${total}`,
            },
          });
        }
        start = Math.max(0, total - suffix);
        end = total - 1;
      } else {
        start = Number.parseInt(startStr, 10);
        end = endStr ? Math.min(total - 1, Number.parseInt(endStr, 10)) : total - 1;
      }

      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) {
        return new Response(null, {
          status: 416,
          headers: {
            ...baseHeaders,
            "Content-Range": `bytes */${total}`,
          },
        });
      }

      const chunkLen = end - start + 1;
      return new Response(isHead ? null : new Uint8Array(entry.buffer.subarray(start, end + 1)), {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Content-Length": String(chunkLen),
        },
      });
    }

    return new Response(isHead ? null : new Uint8Array(entry.buffer), {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Length": String(total),
      },
    });
  });

  app.get("/api/health", (c) => {
    return c.json({
      status: "ok",
      version: pkg.version || "1.0.0",
      needsSetup: config.needsSetup,
      botReady: bot.isReady(),
      lavalinkConnected: bot.music.isLavalinkConnected(),
      uptime: Math.floor((Date.now() - startedAt) / 1000),
    });
  });

  app.get("/api/meta", async (c) => {
    const probe = bot.music.isLavalinkConnected() ? undefined : await bot.probeLavalink();
    const session = getSessionFromContext(c, db);
    const isBotOwner = session ? bot.isBotOwner(session.user.id) : false;
    return c.json(buildMeta(probe, { isBotOwner }));
  });

  app.get("/api/radio/stations", (c) => {
    return c.json({ stations: RADIO_STATIONS });
  });

  registerSetupRoutes(app, bot, db);

  app.get("/api/auth/login", (c) => {
    if (!config.hasOAuthConfig) {
      return c.text(
        "Discord OAuth2 is not configured. Set DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET in .env.",
        503
      );
    }

    const state = randomBytes(16).toString("hex");
    setCookie(c, OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 600,
      secure: config.isSecureCookie,
    });

    const params = new URLSearchParams({
      client_id: config.discordClientId,
      response_type: "code",
      redirect_uri: config.discordRedirectUri,
      scope: "identify guilds",
      state,
    });

    return c.redirect(`${DISCORD_OAUTH_AUTHORIZE}?${params.toString()}`);
  });

  app.get("/api/auth/callback", async (c) => {
    const code = c.req.query("code");
    const state = c.req.query("state");
    const expectedState = getCookie(c, OAUTH_STATE_COOKIE_NAME);
    deleteCookie(c, OAUTH_STATE_COOKIE_NAME, { path: "/" });

    if (!code || !state || !expectedState || state !== expectedState) {
      return c.redirect("/?error=oauth_state");
    }

    if (!config.hasOAuthConfig) {
      return c.redirect("/?error=oauth_unconfigured");
    }

    try {
      const body = new URLSearchParams({
        client_id: config.discordClientId,
        client_secret: config.discordClientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: config.discordRedirectUri,
      });

      const tokenRes = await fetch(DISCORD_OAUTH_TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });

      if (!tokenRes.ok) {
        return c.redirect("/?error=oauth_token");
      }

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (!tokenJson.access_token) {
        return c.redirect("/?error=oauth_token");
      }

      const user = await fetchDiscordUser(tokenJson.access_token);
      clearGuildCacheForUser(user.id);
      const tokenExpiresAt =
        typeof tokenJson.expires_in === "number" && Number.isFinite(tokenJson.expires_in)
          ? Date.now() + Math.max(60, tokenJson.expires_in) * 1000
          : Date.now() + 6 * 24 * 60 * 60 * 1000;
      const session = db.createSession(user, tokenJson.access_token, undefined, {
        refreshToken: tokenJson.refresh_token ?? null,
        tokenExpiresAt,
      });
      setSessionCookie(c, session.id);

      return c.redirect("/");
    } catch (error) {
      console.error("[Auth] OAuth callback failed:", error);
      return c.redirect("/?error=oauth_failed");
    }
  });

  app.post("/api/auth/logout", (c) => {
    const session = getSessionFromContext(c, db);
    if (session) {
      wsHub.disconnectSession(session.id);
      db.deleteSession(session.id);
      clearGuildCacheForUser(session.user.id);
    }
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  app.post("/api/activity/token", async (c) => {
    if (!config.discordActivityEnabled) {
      return c.json({ error: "Discord Activity support is disabled." }, 403);
    }
    if (!config.hasOAuthConfig) {
      return c.json({ error: "Discord OAuth2 is not configured." }, 503);
    }

    let code = "";
    try {
      const payload = (await c.req.json()) as { code?: unknown };
      if (typeof payload?.code === "string") {
        code = payload.code.trim();
      }
    } catch {
      return c.json({ error: "Invalid JSON payload." }, 400);
    }

    if (!code || code.length > 512) {
      return c.json({ error: "A valid authorization code is required." }, 400);
    }

    try {
      const body = new URLSearchParams({
        client_id: config.discordClientId,
        client_secret: config.discordClientSecret,
        grant_type: "authorization_code",
        code,
      });

      const tokenRes = await fetch(DISCORD_OAUTH_TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: AbortSignal.timeout(8000),
      });

      if (!tokenRes.ok) {
        return c.json({ error: "Failed to exchange Discord authorization code." }, 401);
      }

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (!tokenJson.access_token) {
        return c.json({ error: "Failed to exchange Discord authorization code." }, 401);
      }

      const user = await fetchDiscordUser(tokenJson.access_token);
      clearGuildCacheForUser(user.id);
      const tokenExpiresAt =
        typeof tokenJson.expires_in === "number" && Number.isFinite(tokenJson.expires_in)
          ? Date.now() + Math.max(60, tokenJson.expires_in) * 1000
          : Date.now() + 6 * 24 * 60 * 60 * 1000;
      const session = db.createSession(user, tokenJson.access_token, undefined, {
        refreshToken: tokenJson.refresh_token ?? null,
        tokenExpiresAt,
      });
      try {
        setSessionCookie(c, session.id);
      } catch {
        // Best-effort cookie write for non-iframe contexts
      }

      return c.json({
        access_token: tokenJson.access_token,
        sessionToken: createSignedSessionCookie(session.id),
        user,
      });
    } catch (error) {
      console.error("[Auth] Activity token exchange failed:", error);
      return c.json({ error: "Discord token exchange failed." }, 502);
    }
  });

  app.get("/api/me", async (c) => {
    const probe = bot.music.isLavalinkConnected() ? undefined : await bot.probeLavalink();
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ authenticated: false, meta: buildMeta(probe) }, 401);
    }

    if (!db.hasStoredUserPreferences(session.user.id)) {
      const cookiePrefs = readPrefsCookie(c);
      if (cookiePrefs) {
        db.updateUserPreferences(session.user.id, cookiePrefs);
      }
    }
    const preferences = db.getUserPreferences(session.user.id);
    writePrefsCookie(c, preferences);

    const oauthGuilds = await fetchDiscordUserGuilds(session, db);
    const guilds = await bot.resolveUserGuildContext(session.user.id, oauthGuilds);
    const isBotOwner = bot.isBotOwner(session.user.id);
    const canAccessSystem = isBotOwner || bot.isAnyGuildOwner(session.user.id);

    return c.json({
      authenticated: true,
      user: session.user,
      isBotOwner,
      canAccessSystem,
      meta: buildMeta(probe, { isBotOwner }),
      guilds,
      preferences,
    });
  });

  app.post("/api/preferences", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    let body: Partial<UserPreferencesDTO> = {};
    try {
      const raw = await c.req.json();
      if (raw && typeof raw === "object") {
        body = raw as Partial<UserPreferencesDTO>;
      }
    } catch {
      return c.json({ error: "Invalid JSON payload" }, 400);
    }

    const preferences = db.updateUserPreferences(session.user.id, body);
    writePrefsCookie(c, preferences);
    return c.json({ preferences });
  });

  app.get("/api/history", (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    const rawLimit = Number.parseInt(c.req.query("limit") || "50", 10);
    const rawOffset = Number.parseInt(c.req.query("offset") || "0", 10);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, rawLimit)) : 50;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;
    const entries = db.getPlayHistory(session.user.id, limit, offset);
    const total = db.getPlayHistoryCount(session.user.id);
    return c.json({
      entries,
      total,
      hasMore: offset + entries.length < total,
    });
  });

  app.get("/api/recommendations", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const userId = session.user.id;
    const todayKey = new Date().toISOString().slice(0, 10);
    const forceRefresh = c.req.query("refresh") === "1";
    const cacheKey = `${userId}:${todayKey}`;

    if (!forceRefresh) {
      const cached = dailyRecCache.get(cacheKey);
      if (cached && cached.tracks.length > 0) {
        return c.json(cached);
      }
    }

    const history = db.getPlayHistory(userId, 50);
    const liked = db.ensureLikedPlaylist(userId).tracks;
    const pinned = db.getPinnedTracks(userId, 20).map((p) => p.track);

    const pool: TrackDTO[] = [];
    const seenPoolIds = new Set<string>();
    for (const candidate of [...history.map((h) => h.track), ...pinned, ...liked]) {
      if (candidate.isStream || !candidate.identifier || seenPoolIds.has(candidate.identifier)) {
        continue;
      }
      seenPoolIds.add(candidate.identifier);
      pool.push(candidate);
    }

    if (pool.length === 0) {
      return c.json({
        tracks: [],
        basedOn: [],
        date: todayKey,
      } satisfies DailyRecommendationsDTO);
    }

    const requester = {
      id: userId,
      username: session.user.globalName || session.user.username,
      avatarUrl: session.user.avatarUrl,
    };

    const seedOffset = forceRefresh
      ? Math.floor(Math.random() * pool.length)
      : hashSeed(`${userId}:${todayKey}`) % pool.length;

    const chosenSeeds: TrackDTO[] = [];
    const seenArtists = new Set<string>();
    for (let i = 0; i < pool.length && chosenSeeds.length < 3; i++) {
      const item = pool[(seedOffset + i) % pool.length];
      const artistKey = cleanArtistTag(item.author).toLowerCase();
      if (chosenSeeds.length === 0 || !artistKey || !seenArtists.has(artistKey)) {
        chosenSeeds.push(item);
        if (artistKey) seenArtists.add(artistKey);
      }
    }
    if (chosenSeeds.length < Math.min(3, pool.length)) {
      for (const item of pool) {
        if (chosenSeeds.length >= 3) break;
        if (!chosenSeeds.some((s) => s.identifier === item.identifier)) {
          chosenSeeds.push(item);
        }
      }
    }

    const excludedIds = new Set<string>(history.slice(0, 8).map((h) => h.track.identifier));
    for (const s of chosenSeeds) {
      excludedIds.add(s.identifier);
    }

    const lists = await Promise.allSettled(
      chosenSeeds.map((seed) => bot.music.getRelatedTracks(seed, requester, 12))
    );

    const fulfilledLists: TrackDTO[][] = [];
    for (const outcome of lists) {
      if (outcome.status === "fulfilled" && outcome.value.length > 0) {
        fulfilledLists.push(outcome.value);
      }
    }

    const picked: TrackDTO[] = [];
    const seenIds = new Set<string>(excludedIds);
    const seenTitles = new Set<string>(chosenSeeds.map((s) => normTitleKey(s.title)).filter(Boolean));
    const maxLen = fulfilledLists.reduce((m, l) => Math.max(m, l.length), 0);

    for (let i = 0; i < maxLen && picked.length < 10; i++) {
      for (const list of fulfilledLists) {
        const track = list[i];
        if (!track || track.isStream || !track.identifier) continue;
        if (seenIds.has(track.identifier)) continue;
        const tKey = normTitleKey(track.title);
        if (tKey && seenTitles.has(tKey)) continue;
        seenIds.add(track.identifier);
        if (tKey) seenTitles.add(tKey);
        picked.push(track);
        if (picked.length >= 10) break;
      }
    }

    const basedOn = chosenSeeds.map((s) => s.title).slice(0, 3);
    const payload: DailyRecommendationsDTO = {
      tracks: picked,
      basedOn,
      date: todayKey,
    };

    if (picked.length > 0) {
      dailyRecCache.set(cacheKey, payload);
    }
    return c.json(payload);
  });

  const buildStatsForRequest = async (
    userId: string,
    username: string,
    rawScope?: string | null,
    rawPeriod?: string | null,
    rawGuildId?: string | null
  ) => {
    const scope: WrappedScope = rawScope === "guild" ? "guild" : "user";
    const period: WrappedPeriod =
      rawPeriod === "year" || rawPeriod === "all" ? rawPeriod : "month";
    const guildId = rawGuildId?.trim() || "";
    const guildSettings = guildId ? db.getGuildSettings(guildId) : null;
    const timezone = guildSettings?.timezone || "UTC";

    if (scope === "guild") {
      if (!guildId || !(await bot.ensureGuildAccess(guildId, userId))) {
        return { error: "Select a server you have access to for Server Wrapped.", status: 403 as const };
      }
      const guildName = bot.client.guilds.cache.get(guildId)?.name || "Server";
      return {
        stats: db.getListeningStats({
          scope: "guild",
          period,
          guildId,
          title: `${guildName} Wrapped`,
          timezone,
        }),
      };
    }

    return {
      stats: db.getListeningStats({
        scope: "user",
        period,
        userId,
        title: `${username}'s Wrapped`,
        timezone,
      }),
    };
  };

  app.get("/api/stats", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) return c.json({ error: "Unauthorized" }, 401);

    const res = await buildStatsForRequest(
      session.user.id,
      session.user.globalName || session.user.username,
      c.req.query("scope"),
      c.req.query("period"),
      c.req.query("guildId")
    );
    if ("error" in res) {
      return c.json({ error: res.error }, res.status);
    }
    return c.json(res.stats);
  });

  app.get("/api/stats/whoknows", (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) return c.json({ error: "Unauthorized" }, 401);

    const guildId = (c.req.query("guildId") || "").trim();
    if (!guildId || !bot.hasGuildAccess(guildId, session.user.id)) {
      return c.json({ error: "You do not have access to this server." }, 403);
    }

    const artist = (c.req.query("artist") || "").trim();
    if (!artist) {
      return c.json({ error: "Missing artist query parameter." }, 400);
    }

    return c.json(db.getWhoKnowsArtist(guildId, artist));
  });

  app.get("/api/stats/leaderboard", (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) return c.json({ error: "Unauthorized" }, 401);

    const guildId = (c.req.query("guildId") || "").trim();
    if (!guildId || !bot.hasGuildAccess(guildId, session.user.id)) {
      return c.json({ error: "You do not have access to this server." }, 403);
    }

    const rawPeriod = (c.req.query("period") || "all").trim().toLowerCase();
    if (rawPeriod !== "month" && rawPeriod !== "year" && rawPeriod !== "all") {
      return c.json({ error: "Invalid period. Use month, year, or all." }, 400);
    }

    return c.json(db.getServerLeaderboard(guildId, rawPeriod));
  });

  app.get("/api/stats/card.png", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) return c.json({ error: "Unauthorized" }, 401);

    const res = await buildStatsForRequest(
      session.user.id,
      session.user.globalName || session.user.username,
      c.req.query("scope"),
      c.req.query("period"),
      c.req.query("guildId")
    );
    if ("error" in res) {
      return c.json({ error: res.error }, res.status);
    }
    const png = renderWrappedCardPng(res.stats);
    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
        "Content-Disposition": `inline; filename="cadence-wrapped-${res.stats.scope}-${res.stats.period}.png"`,
      },
    });
  });

  app.post("/api/stats/send-dm", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) return c.json({ error: "Unauthorized" }, 401);

    const body = (await c.req.json().catch(() => ({}))) as {
      scope?: string;
      period?: string;
      guildId?: string;
    };
    const res = await buildStatsForRequest(
      session.user.id,
      session.user.globalName || session.user.username,
      body.scope,
      body.period,
      body.guildId
    );
    if ("error" in res) {
      return c.json({ error: res.error }, res.status);
    }
    try {
      await bot.sendWrappedDm(session.user.id, res.stats);
      return c.json({ ok: true });
    } catch (error) {
      return c.json(
        { error: error instanceof Error ? error.message : "Could not send DM." },
        400
      );
    }
  });

  app.get("/api/artwork", async (c) => {
    const rawUrl = c.req.query("url");
    if (!rawUrl) {
      return c.json({ error: "Missing url query parameter" }, 400);
    }

    let currentUrl = parseAllowedArtworkUrl(rawUrl);
    if (!currentUrl) {
      return c.json({ error: "Artwork host is not allowed" }, 400);
    }

    try {
      let res: globalThis.Response | null = null;
      for (let hops = 0; hops <= 2; hops++) {
        res = await fetch(currentUrl.toString(), {
          signal: AbortSignal.timeout(8000),
          redirect: "manual",
          headers: {
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            "User-Agent": "Mozilla/5.0",
          },
        });

        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location) {
            return c.json({ error: "Invalid upstream redirect" }, 502);
          }
          const nextUrl = parseAllowedArtworkUrl(location, currentUrl);
          if (!nextUrl) {
            return c.json({ error: "Redirected artwork host is not allowed" }, 400);
          }
          currentUrl = nextUrl;
          continue;
        }
        break;
      }

      if (!res || !res.ok) {
        return c.json({ error: "Failed to fetch artwork" }, res ? 502 : 504);
      }

      const contentType = res.headers.get("content-type") || "";
      if (!contentType.toLowerCase().startsWith("image/") || contentType.toLowerCase().includes("svg")) {
        return c.json({ error: "Upstream response is not an image" }, 400);
      }

      // Reject YouTube's known 120x90 grey placeholder on maxresdefault/sddefault so client falls back cleanly
      if (
        currentUrl.hostname.toLowerCase().endsWith("ytimg.com") &&
        /\/(?:maxresdefault|sddefault)\.(?:jpg|webp)$/i.test(currentUrl.pathname) &&
        res.headers.get("content-length") === "1097"
      ) {
        return c.json({ error: "YouTube placeholder thumbnail" }, 404);
      }

      return new Response(res.body, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=86400",
        },
      });
    } catch {
      return c.json({ error: "Artwork fetch failed" }, 502);
    }
  });

  app.get("/api/search/suggest", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const q = (c.req.query("q") || "").trim();
    if (q.length < 2) {
      return c.json({ query: q, suggestions: [], tracks: [] } satisfies SearchSuggestResponseDTO);
    }

    const rawSource = (c.req.query("source") || "auto") as SearchSource;
    const requestedSource: SearchSource = VALID_SEARCH_SOURCES.has(rawSource) ? rawSource : "auto";
    const source: SearchSource =
      requestedSource === "auto"
        ? db.getUserPreferences(session.user.id).defaultSearchSource
        : requestedSource;

    const cacheKey = `${source}:${q.toLowerCase()}`;
    const payload = await suggestCache.getOrCompute(
      cacheKey,
      async () => {
        const [suggestRes, trackRes] = await Promise.allSettled([
          (async () => {
            const res = await fetch(
              `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(q)}`,
              {
                signal: AbortSignal.timeout(3000),
                headers: { "User-Agent": "Mozilla/5.0" },
              }
            );
            if (!res.ok) return [] as string[];
            const data = (await res.json()) as unknown;
            if (!Array.isArray(data) || !Array.isArray(data[1])) return [] as string[];
            return data[1]
              .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
              .slice(0, 6);
          })(),
          bot.music.search(q, source, undefined),
        ]);

        const suggestions = suggestRes.status === "fulfilled" ? suggestRes.value : [];
        const tracks =
          trackRes.status === "fulfilled"
            ? trackRes.value.tracks.slice(0, 4).map(stripTrackRequester)
            : ([] as TrackDTO[]);

        return { query: q, suggestions, tracks } satisfies SearchSuggestResponseDTO;
      },
      {
        shouldCache: (res) => res.suggestions.length > 0 || res.tracks.length > 0,
      }
    );

    return c.json(payload);
  });

  const EXPLORE_DEFAULT_QUERIES: Record<string, string> = {
    ytmsearch: "top global hits",
    ytsearch: "trending music video",
    spsearch: "today top hits",
    scsearch: "electronic chill remix",
    dzsearch: "top hits",
  };

  app.get("/api/explore", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const rawSource = (c.req.query("source") || "ytmsearch") as SearchSource;
    const source: SearchSource =
      VALID_SEARCH_SOURCES.has(rawSource) && rawSource !== "auto" ? rawSource : "ytmsearch";
    const customQuery = (c.req.query("q") || "").trim();
    const query = customQuery || EXPLORE_DEFAULT_QUERIES[source] || "top hits";
    const cacheKey = `${source}:${query.toLowerCase()}`;
    const forceRefresh = c.req.query("refresh") === "1";

    try {
      const sliced = await exploreCache.getOrCompute(
        cacheKey,
        async () => {
          const { tracks } = await bot.music.search(query, source, undefined);
          return tracks.slice(0, 12).map(stripTrackRequester);
        },
        {
          forceRefresh,
          shouldCache: (tracks) => tracks.length > 0,
        }
      );
      return c.json({ source, query, tracks: sliced });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to load explore tracks.";
      return c.json({ error: msg, source, query, tracks: [] }, 502);
    }
  });

  app.get("/api/artist", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const name = (c.req.query("name") || "").trim();
    if (!name) {
      return c.json({ error: "Missing artist name" }, 400);
    }

    const rawSort = (c.req.query("sort") || "popular").trim().toLowerCase();
    const sort = rawSort === "recent" ? "recent" : "popular";
    const rawSource = (c.req.query("source") || "auto").trim().toLowerCase();
    const validSources = new Set<SearchSource>([
      "auto",
      "ytmsearch",
      "ytsearch",
      "spsearch",
      "scsearch",
      "dzsearch",
    ]);
    const source: SearchSource = validSources.has(rawSource as SearchSource)
      ? (rawSource as SearchSource)
      : "auto";
    const forceRefresh = c.req.query("refresh") === "1";
    const trackId = (c.req.query("trackId") || "").trim().slice(0, 64) || undefined;
    const trackUri = (c.req.query("trackUri") || "").trim().slice(0, 300) || undefined;
    const trackAuthor = (c.req.query("trackAuthor") || "").trim().slice(0, 200) || undefined;
    const channelUrl = (c.req.query("channelUrl") || "").trim().slice(0, 200) || undefined;
    const rawBrowseId = (c.req.query("browseId") || "").trim();
    const browseId = /^UC[A-Za-z0-9_-]{18,32}$/.test(rawBrowseId) ? rawBrowseId : undefined;

    const seedKey = (browseId || channelUrl || trackId || trackUri || "").toLowerCase();
    const cacheKey = `${name.toLowerCase()}:${seedKey}:${sort}:${source}`;

    try {
      const profile = await artistCache.getOrCompute(
        cacheKey,
        async () => {
          const rawProfile = await bot.music.getArtistProfile(name, undefined, {
            sort,
            source,
            trackId,
            trackUri,
            trackAuthor,
            channelUrl,
            browseId,
          });
          return {
            ...rawProfile,
            topSongs: rawProfile.topSongs.map(stripTrackRequester),
          };
        },
        {
          forceRefresh,
          shouldCache: (p) => p.topSongs.length > 0,
        }
      );
      return c.json(profile);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to load artist profile.";
      const status = msg.includes("not connected") ? 503 : 502;
      return c.json({ error: msg }, status);
    }
  });

  app.get("/api/related", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const id = (c.req.query("id") || "").trim();
    const title = (c.req.query("title") || "").trim();
    const author = (c.req.query("author") || "").trim();
    const sourceName = (c.req.query("source") || "youtube").trim();
    const uri = (c.req.query("uri") || "").trim() || null;

    if (!id && !title) {
      return c.json({ tracks: [] });
    }

    const cacheKey = `${sourceName.toLowerCase()}:${id || title.toLowerCase()}:${author.toLowerCase()}`;

    try {
      const tracks = await relatedCache.getOrCompute(
        cacheKey,
        async () => {
          const list = await bot.music.getRelatedTracks(
            { identifier: id, title, author, sourceName, uri },
            undefined,
            20
          );
          return list.map(stripTrackRequester);
        },
        {
          shouldCache: (list) => list.length > 0,
        }
      );
      return c.json({ tracks });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to load related tracks.";
      const status = msg.includes("not connected") ? 503 : 502;
      return c.json({ error: msg, tracks: [] }, status);
    }
  });

  const buildSystemInfo = (): SystemInfoDTO => {
    let lavalinkConnected = false;
    let lavalinkVersion: string | null = null;
    let lavaplayer: string | null = null;
    let jvm: string | null = null;
    let plugins: { name: string; version: string }[] = [];
    let lavalinkStats: SystemInfoDTO["lavalink"]["stats"] = null;

    for (const node of bot.music.manager.nodeManager.nodes.values()) {
      if (node.connected) {
        lavalinkConnected = true;
        lavalinkVersion = node.info?.version?.semver ?? "4.x";
        lavaplayer = node.info?.lavaplayer ?? null;
        jvm = node.info?.jvm ?? null;
        plugins = Array.isArray(node.info?.plugins)
          ? node.info.plugins.map((p) => ({ name: p.name, version: p.version }))
          : [];
        if (node.stats && typeof node.stats.players === "number") {
          const memUsed = typeof node.stats.memory?.used === "number" ? node.stats.memory.used : 0;
          const memRes =
            typeof node.stats.memory?.reservable === "number" ? node.stats.memory.reservable : 0;
          const cpuLoad =
            typeof node.stats.cpu?.lavalinkLoad === "number"
              ? node.stats.cpu.lavalinkLoad
              : typeof node.stats.cpu?.systemLoad === "number"
                ? node.stats.cpu.systemLoad
                : 0;
          lavalinkStats = {
            players: node.stats.players,
            playingPlayers: node.stats.playingPlayers ?? 0,
            uptimeMs: node.stats.uptime ?? 0,
            cpuLoad: Math.round(cpuLoad * 1000) / 1000,
            memoryUsedMb: Math.round(memUsed / (1024 * 1024)),
            memoryReservableMb: Math.round(memRes / (1024 * 1024)),
            frameDeficit:
              typeof node.stats.frameStats?.deficit === "number"
                ? node.stats.frameStats.deficit
                : null,
            frameNulled:
              typeof node.stats.frameStats?.nulled === "number"
                ? node.stats.frameStats.nulled
                : null,
          };
        }
        break;
      }
    }

    const activePlayers =
      typeof bot.music?.getDiagnosticsSnapshot === "function"
        ? bot.music.getDiagnosticsSnapshot()
        : [];
    const wsPing = bot.client?.ws?.ping;
    const wsStatus = bot.client?.ws?.status;
    const logSummary = getLogSummary();

    return {
      appVersion: pkg.version || "1.0.0",
      trackStuckTimeoutMs: config.trackStuckTimeoutMs,
      timezone: db.getSystemTimezone(),
      ownerOnlyInvites: db.getOwnerOnlyInvites(),
      domain: {
        dashboardUrl: config.dashboardUrl,
        redirectUri: config.discordRedirectUri,
        isHttps: config.isSecureCookie,
      },
      runtime: {
        name: "Bun",
        version: typeof Bun !== "undefined" ? Bun.version : process.versions.node,
        platform: process.platform,
        arch: process.arch,
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
        memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      },
      bot: {
        ready: typeof bot.isReady === "function" ? bot.isReady() : false,
        guildCount: bot.client?.guilds?.cache?.size ?? 0,
        wsPingMs: typeof wsPing === "number" && Number.isFinite(wsPing) && wsPing >= 0 ? Math.round(wsPing) : null,
        wsStatus: typeof wsStatus === "number" ? wsStatus : null,
      },
      lavalink: {
        connected: lavalinkConnected,
        version: lavalinkVersion,
        lavaplayer,
        jvm,
        plugins,
        stats: lavalinkStats,
      },
      activePlayers,
      dependencies: { ...pkg.dependencies },
      devDependencies: { ...pkg.devDependencies },
      logCount: getLogCount(),
      logSummary,
      update: { ...cachedUpdateStatus },
      discordActivityEnabled: config.discordActivityEnabled,
      multiBotCount: getMultiBotCount(),
    };
  };

  app.get("/api/system/info", (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!bot.isBotOwner(session.user.id) && !bot.isAnyGuildOwner(session.user.id)) {
      return c.json({ error: "Server owner or bot owner access required." }, 403);
    }
    const skipAutoCheck =
      process.env.CADENCE_DISABLE_UPDATE_CHECK === "1" || process.env.NODE_ENV === "test";
    if (!skipAutoCheck) {
      const checkedMs = cachedUpdateStatus.checkedAt ? Date.parse(cachedUpdateStatus.checkedAt) : NaN;
      if (!Number.isFinite(checkedMs) || Date.now() - checkedMs >= UPDATE_CHECK_TTL_MS) {
        void refreshUpdateStatus(false);
      }
    }
    return c.json(buildSystemInfo());
  });

  app.post("/api/system/check-updates", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!bot.isBotOwner(session.user.id) && !bot.isAnyGuildOwner(session.user.id)) {
      return c.json({ error: "Server owner or bot owner access required." }, 403);
    }
    const update = await refreshUpdateStatus(true);
    return c.json({
      ok: update.status !== "error",
      update,
      info: buildSystemInfo(),
    });
  });

  app.post("/api/system/domain", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!bot.isBotOwner(session.user.id) && !bot.isAnyGuildOwner(session.user.id)) {
      return c.json({ error: "Server owner or bot owner access required." }, 403);
    }

    let rawUrl = "";
    try {
      const body = (await c.req.json()) as { dashboardUrl?: unknown };
      if (typeof body?.dashboardUrl === "string") {
        rawUrl = body.dashboardUrl.trim();
      }
    } catch {
      return c.json({ error: "Invalid JSON payload." }, 400);
    }

    if (!rawUrl) {
      return c.json({ error: "Please enter a valid http:// or https:// domain URL." }, 400);
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return c.json({ error: "Invalid URL format. Include http:// or https://." }, 400);
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return c.json({ error: "Domain URL must start with http:// or https://." }, 400);
    }

    const normalized = parsed.origin + (parsed.pathname && parsed.pathname !== "/" ? parsed.pathname.replace(/\/+$/, "") : "");
    const saved = db.updateDashboardUrl(normalized);
    applyStoredConfig(saved);
    wsHub.broadcastMeta();

    return c.json({
      ok: true,
      info: buildSystemInfo(),
    });
  });

  app.post("/api/system/timeout", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!bot.isBotOwner(session.user.id) && !bot.isAnyGuildOwner(session.user.id)) {
      return c.json({ error: "Server owner or bot owner access required." }, 403);
    }

    let timeoutMs: number | null = null;
    try {
      const body = (await c.req.json()) as { trackStuckTimeoutMs?: unknown };
      if (typeof body?.trackStuckTimeoutMs === "number" && Number.isFinite(body.trackStuckTimeoutMs)) {
        timeoutMs = Math.round(body.trackStuckTimeoutMs);
      }
    } catch {
      return c.json({ error: "Invalid JSON payload." }, 400);
    }

    if (timeoutMs === null || timeoutMs < 5000 || timeoutMs > 60000) {
      return c.json({ error: "Timeout must be between 5000 ms (5s) and 60000 ms (60s)." }, 400);
    }

    const saved = db.updateTrackStuckTimeoutMs(timeoutMs);
    applyStoredConfig(saved);

    return c.json({
      ok: true,
      info: buildSystemInfo(),
    });
  });

  app.post("/api/system/timezone", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!bot.isBotOwner(session.user.id) && !bot.isAnyGuildOwner(session.user.id)) {
      return c.json({ error: "Server owner or bot owner access required." }, 403);
    }

    let rawTz = "";
    try {
      const body = (await c.req.json()) as { timezone?: unknown };
      if (typeof body?.timezone === "string") {
        rawTz = body.timezone.trim();
      }
    } catch {
      return c.json({ error: "Invalid JSON payload." }, 400);
    }

    if (!isValidTimeZone(rawTz)) {
      return c.json({ error: "Invalid IANA timezone identifier." }, 400);
    }

    db.updateSystemTimezone(rawTz);
    return c.json({
      ok: true,
      info: buildSystemInfo(),
    });
  });

  app.post("/api/system/invites", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!bot.isBotOwner(session.user.id)) {
      return c.json({ error: "Only the Bot Owner can change server invite restrictions." }, 403);
    }

    let enabled: boolean | null = null;
    try {
      const body = (await c.req.json()) as { ownerOnlyInvites?: unknown };
      if (typeof body?.ownerOnlyInvites === "boolean") {
        enabled = body.ownerOnlyInvites;
      }
    } catch {
      return c.json({ error: "Invalid JSON payload." }, 400);
    }

    if (enabled === null) {
      return c.json({ error: "Missing boolean field ownerOnlyInvites." }, 400);
    }

    db.updateOwnerOnlyInvites(enabled);
    wsHub.broadcastMeta();

    return c.json({
      ok: true,
      ownerOnlyInvites: enabled,
      info: buildSystemInfo(),
    });
  });

  app.get("/api/system/export", (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    const isBotOwner = bot.isBotOwner(session.user.id);
    if (!isBotOwner && !bot.isAnyGuildOwner(session.user.id)) {
      return c.json({ error: "Server owner or bot owner access required." }, 403);
    }

    const includeHistory = c.req.query("includeHistory") !== "0";
    const includeCredentials = c.req.query("includeCredentials") === "1";
    if (includeCredentials && !isBotOwner) {
      return c.json({ error: "Only the Bot Owner can export credentials." }, 403);
    }

    const bundle = db.exportFullBackup({
      appVersion: pkg.version || "1.0.0",
      includeHistory,
      includeCredentials,
    });

    const headers: Record<string, string> = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    };
    if (c.req.query("download") === "1") {
      const dateStamp = new Date().toISOString().slice(0, 10);
      headers["Content-Disposition"] = `attachment; filename="cadence-backup-${dateStamp}.json"`;
    }

    return new Response(JSON.stringify(bundle, null, 2), {
      status: 200,
      headers,
    });
  });

  app.post("/api/system/import", async (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    const isBotOwner = bot.isBotOwner(session.user.id);
    if (!isBotOwner && !bot.isAnyGuildOwner(session.user.id)) {
      return c.json({ error: "Server owner or bot owner access required." }, 403);
    }

    const maxBytes = 25 * 1024 * 1024;
    const contentLength = Number.parseInt(c.req.header("content-length") || "0", 10);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return c.json({ error: "Backup file is too large (max 25 MB)." }, 413);
    }

    let rawText = "";
    try {
      rawText = await c.req.text();
    } catch {
      return c.json({ error: "Failed to read request body." }, 400);
    }
    if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
      return c.json({ error: "Backup file is too large (max 25 MB)." }, 413);
    }

    let body: {
      bundle?: unknown;
      mode?: unknown;
      includeCredentials?: unknown;
      includeHistory?: unknown;
      format?: unknown;
    };
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return c.json({ error: "Invalid JSON payload." }, 400);
      }
      body = parsed as typeof body;
    } catch {
      return c.json({ error: "Invalid JSON payload." }, 400);
    }

    const includeCredentials = Boolean(body.includeCredentials);
    if (includeCredentials && !isBotOwner) {
      return c.json({ error: "Only the Bot Owner can import credentials." }, 403);
    }

    const rawBundle =
      body.bundle !== undefined
        ? body.bundle
        : body.format === "cadence-backup"
          ? body
          : undefined;
    const validated = validateBackupBundle(rawBundle);
    if (!validated.ok) {
      return c.json({ error: validated.error }, 400);
    }

    const result = db.importFullBackup(validated.bundle, {
      mode: body.mode === "replace" ? "replace" : "merge",
      includeCredentials,
      includeHistory: body.includeHistory !== false,
      skipSetupCompleted: false,
    });
    applyStoredConfig(db.getAppConfig());
    wsHub.broadcastMeta();

    return c.json({
      ok: true,
      ...result,
    });
  });

  app.get("/api/system/logs", (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!bot.isBotOwner(session.user.id) && !bot.isAnyGuildOwner(session.user.id)) {
      return c.json({ error: "Server owner or bot owner access required." }, 403);
    }
    const rawLimit = Number(c.req.query("limit") || 500);
    const limit = Number.isFinite(rawLimit) ? Math.max(50, Math.min(1000, Math.floor(rawLimit))) : 500;
    const info = buildSystemInfo();
    const summary = getLogSummary();
    if (c.req.query("download") === "1") {
      const dateStamp = new Date().toISOString().slice(0, 10);
      const playersSection =
        info.activePlayers && info.activePlayers.length > 0
          ? JSON.stringify(info.activePlayers, null, 2)
          : "[] (no active voice players)";
      const header = [
        `# Cadence Debug Report`,
        `# Generated: ${new Date().toISOString()}`,
        ``,
        `## System Info`,
        JSON.stringify(info, null, 2),
        ``,
        `## Active Players (${info.activePlayers?.length ?? 0})`,
        playersSection,
        ``,
        `## Recent Server Logs (${summary.total} buffered: ${summary.error} error, ${summary.warn} warn, ${summary.info} info, ${summary.log} log)`,
        formatLogsText(1000) || "(no logs captured yet)",
        ``,
      ].join("\n");
      return new Response(header, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": `attachment; filename="cadence-debug-${dateStamp}.txt"`,
        },
      });
    }

    return c.json({
      info,
      summary,
      logs: getRecentLogs(limit),
      text: formatLogsText(limit),
    });
  });

  app.post("/api/system/logs/clear", (c) => {
    const session = getSessionFromContext(c, db);
    if (!session) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (!bot.isBotOwner(session.user.id) && !bot.isAnyGuildOwner(session.user.id)) {
      return c.json({ error: "Server owner or bot owner access required." }, 403);
    }
    clearLogs();
    console.log("[Cadence] Debug log buffer cleared by system owner.");
    const info = buildSystemInfo();
    const summary = getLogSummary();
    return c.json({
      ok: true,
      info,
      summary,
      logs: getRecentLogs(500),
      text: formatLogsText(500),
    });
  });

  app.get("/ws", wsHub.handleUpgrade());

  // Serve built frontend static assets with long-lived immutable cache for hashed Vite bundles
  if (existsSync(webDistDir)) {
    app.use("/assets/*", async (c, next) => {
      await next();
      if (c.res.status === 200) {
        c.header("Cache-Control", "public, max-age=31536000, immutable");
      }
    });
    for (const entryPath of ["/", "/index.html"]) {
      app.use(entryPath, async (c, next) => {
        await next();
        if (c.res.status === 200) {
          c.header("Cache-Control", "no-cache");
        }
      });
    }
    app.use("/*", serveStatic({ root: "./web/dist" }));
  }

  // SPA fallback for client routes (RAM-cached with mtime revalidation)
  app.get("*", async (c) => {
    if (c.req.path.startsWith("/api/") || c.req.path === "/ws") {
      return c.json({ error: "Not found" }, 404);
    }
    if (existsSync(indexHtmlPath)) {
      const mtimeMs = statSync(indexHtmlPath).mtimeMs;
      if (!cachedIndexHtml || cachedIndexHtml.mtimeMs !== mtimeMs) {
        cachedIndexHtml = {
          mtimeMs,
          html: await Bun.file(indexHtmlPath).text(),
        };
      }
      c.header("Cache-Control", "no-cache");
      return c.html(cachedIndexHtml.html);
    }
    return c.text(
      "Cadence frontend has not been built yet. Run `bun run build:web` or `bun run dev:web`.",
      200
    );
  });

  return app;
}
