import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { DiscordOAuthGuild } from "./bot";
import { config } from "./config";
import type { CadenceDatabase, SessionRecord } from "./db";

export const SESSION_COOKIE_NAME = "cadence_session";
export const OAUTH_STATE_COOKIE_NAME = "cadence_oauth_state";
const DISCORD_API_BASE = "https://discord.com/api/v10";
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;

interface CachedGuilds {
  guilds: DiscordOAuthGuild[];
  expiresAt: number;
}

type RefreshTokenResult = {
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: number;
} | null;

const guildCache = new Map<string, CachedGuilds>();
const refreshInFlight = new Map<string, Promise<RefreshTokenResult>>();
const guildFetchInFlight = new Map<string, Promise<DiscordOAuthGuild[]>>();

function signValue(value: string): string {
  return createHmac("sha256", config.sessionSecret).update(value).digest("hex");
}

export function createSignedSessionCookie(sessionId: string): string {
  return `${sessionId}.${signValue(sessionId)}`;
}

export function verifySignedSessionCookie(raw: string | undefined): string | null {
  if (!raw) return null;
  const dotIdx = raw.indexOf(".");
  if (dotIdx <= 0) return null;

  const sessionId = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  const expected = signValue(sessionId);

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return null;

  return sessionId;
}

export function getSessionFromToken(
  rawToken: string | undefined,
  db: CadenceDatabase
): SessionRecord | null {
  const sessionId = verifySignedSessionCookie(rawToken?.trim());
  if (!sessionId) return null;
  return db.getSession(sessionId);
}

export function getSessionFromContext(c: Context, db: CadenceDatabase): SessionRecord | null {
  const authHeader = c.req.header("authorization") || c.req.header("Authorization");
  if (authHeader) {
    const match = authHeader.trim().match(/^Bearer\s+(.+)$/i);
    if (match?.[1]) {
      const tokenSession = getSessionFromToken(match[1], db);
      if (tokenSession) return tokenSession;
    }
  }
  const rawCookie = getCookie(c, SESSION_COOKIE_NAME);
  return getSessionFromToken(rawCookie, db);
}

export function setSessionCookie(c: Context, sessionId: string): void {
  setCookie(c, SESSION_COOKIE_NAME, createSignedSessionCookie(sessionId), {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
    secure: config.isSecureCookie,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
}

export async function fetchDiscordUser(accessToken: string) {
  const res = await fetch(`${DISCORD_API_BASE}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Discord user lookup failed (${res.status}).`);
  }
  const data = (await res.json()) as {
    id: string;
    username: string;
    global_name: string | null;
    avatar: string | null;
  };

  return {
    id: data.id,
    username: data.username,
    globalName: data.global_name ?? null,
    avatarUrl: data.avatar
      ? `https://cdn.discordapp.com/avatars/${data.id}/${data.avatar}.webp?size=128`
      : null,
  };
}

export async function refreshDiscordAccessToken(refreshToken: string): Promise<{
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: number;
} | null> {
  if (!refreshToken || !config.hasOAuthConfig) return null;
  try {
    const body = new URLSearchParams({
      client_id: config.discordClientId,
      client_secret: config.discordClientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    const res = await fetch(`${DISCORD_API_BASE}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? refreshToken,
      tokenExpiresAt: Date.now() + Math.max(60, data.expires_in ?? 604800) * 1000,
    };
  } catch {
    return null;
  }
}

async function refreshSessionTokensOnce(
  session: SessionRecord,
  db?: CadenceDatabase
): Promise<RefreshTokenResult> {
  if (!session.refreshToken) return null;
  const existing = refreshInFlight.get(session.id);
  if (existing) {
    const res = await existing;
    if (res) {
      session.accessToken = res.accessToken;
      session.refreshToken = res.refreshToken;
      session.tokenExpiresAt = res.tokenExpiresAt;
    }
    return res;
  }

  const refreshToken = session.refreshToken;
  const promise = (async (): Promise<RefreshTokenResult> => {
    const next = await refreshDiscordAccessToken(refreshToken);
    if (next) {
      session.accessToken = next.accessToken;
      session.refreshToken = next.refreshToken;
      session.tokenExpiresAt = next.tokenExpiresAt;
      db?.updateSessionTokens(session.id, next.accessToken, next.refreshToken, next.tokenExpiresAt);
    }
    return next;
  })().finally(() => {
    if (refreshInFlight.get(session.id) === promise) {
      refreshInFlight.delete(session.id);
    }
  });

  refreshInFlight.set(session.id, promise);
  return promise;
}

export async function fetchDiscordUserGuilds(
  session: SessionRecord,
  db?: CadenceDatabase
): Promise<DiscordOAuthGuild[]> {
  const userId = session.user.id;
  const cached = guildCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.guilds;
  }

  const pending = guildFetchInFlight.get(userId);
  if (pending) {
    return pending;
  }

  const promise = (async (): Promise<DiscordOAuthGuild[]> => {
    let activeToken = session.accessToken;
    let refreshed = false;

    // Proactively refresh the OAuth2 access token if it is near or past expiry (Discord access tokens expire after 7 days)
    if (
      session.refreshToken &&
      typeof session.tokenExpiresAt === "number" &&
      session.tokenExpiresAt <= Date.now() + 60_000
    ) {
      const next = await refreshSessionTokensOnce(session, db);
      if (next) {
        activeToken = next.accessToken;
        refreshed = true;
      }
    }

    const doFetch = (token: string) =>
      fetch(`${DISCORD_API_BASE}/users/@me/guilds`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
      });

    let res: Response;
    try {
      res = await doFetch(activeToken);
    } catch {
      return cached ? cached.guilds : [];
    }

    // Retry once with a refreshed token if Discord rejected an expired access token
    if (res.status === 401 && !refreshed && session.refreshToken) {
      const next = await refreshSessionTokensOnce(session, db);
      if (next) {
        activeToken = next.accessToken;
        try {
          res = await doFetch(activeToken);
        } catch {
          return cached ? cached.guilds : [];
        }
      }
    }

    if (!res.ok) {
      if (cached) return cached.guilds;
      return [];
    }

    const guilds = (await res.json()) as DiscordOAuthGuild[];
    guildCache.set(userId, {
      guilds,
      expiresAt: Date.now() + 30_000,
    });
    return guilds;
  })().finally(() => {
    if (guildFetchInFlight.get(userId) === promise) {
      guildFetchInFlight.delete(userId);
    }
  });

  guildFetchInFlight.set(userId, promise);
  return promise;
}

export function clearGuildCacheForUser(userId: string): void {
  guildCache.delete(userId);
}
