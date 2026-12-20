import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionsBitField } from "discord.js";

const tempDir = mkdtempSync(join(tmpdir(), "cadence-sec-test-"));
process.env.DATA_DIR = tempDir;

const { CadenceDatabase } = await import("../server/db");
const { CadenceBot } = await import("../server/bot");
const { CadenceWsHub } = await import("../server/ws");
const { createWebApp } = await import("../server/web");
const { redactSecrets } = await import("../server/logger");
const { createSignedSessionCookie, SESSION_COOKIE_NAME, fetchDiscordUserGuilds, clearGuildCacheForUser } =
  await import("../server/auth");
const { config } = await import("../server/config");

function makeMember(id: string, opts?: { roleIds?: string[]; vcId?: string | null; manageGuild?: boolean }) {
  const roleSet = new Set(opts?.roleIds ?? []);
  const perms: bigint[] = [];
  if (opts?.manageGuild) perms.push(PermissionsBitField.Flags.ManageGuild);
  return {
    id,
    user: { bot: false },
    permissions: new PermissionsBitField(perms),
    roles: {
      cache: {
        has: (roleId: string) => roleSet.has(roleId),
      },
    },
    voice: { channelId: opts?.vcId ?? null },
  };
}

describe("security, RBAC, IDOR, and redaction", () => {
  const db = new CadenceDatabase(tempDir);
  const bot = new CadenceBot(db, () => {}, () => {});
  const wsHub = new CadenceWsHub(bot, db);
  const app = createWebApp(bot, db, wsHub);

  afterAll(async () => {
    await bot.stop();
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  test("redactSecrets masks Bot/Basic/Bearer headers, camelCase JSON secrets, SETUP_TOKEN, and quoted spaces", () => {
    const raw = [
      "Authorization: Bot mySuperSecretBotToken123",
      "Authorization: Basic dXNlcjpwYXNz",
      "Authorization: Bearer abcdef1234567890",
      '{"clientSecret": "secret with spaces", "accessToken": "tok-123"}',
      "SETUP_TOKEN=topsecret99",
      'password="my secret pass"',
      "https://discord.com/api/webhooks/12345/abcdef_ghijk",
      "user@example.com 203.0.113.42 127.0.0.1",
    ].join(" | ");

    const clean = redactSecrets(raw);
    expect(clean).not.toContain("mySuperSecretBotToken123");
    expect(clean).not.toContain("dXNlcjpwYXNz");
    expect(clean).not.toContain("abcdef1234567890");
    expect(clean).not.toContain("secret with spaces");
    expect(clean).not.toContain("tok-123");
    expect(clean).not.toContain("topsecret99");
    expect(clean).not.toContain("my secret pass");
    expect(clean).not.toContain("abcdef_ghijk");
    expect(clean).not.toContain("user@example.com");
    expect(clean).not.toContain("203.0.113.42");
    expect(clean).toContain("127.0.0.1");
  });

  test("blocks cross-guild IDOR on /api/stats* and disconnects WS on logout", async () => {
    const guildId = "sec-guild-1";
    const memberUser = { id: "u-member", username: "member", globalName: "Member", avatarUrl: null };
    const outsiderUser = { id: "u-outsider", username: "outsider", globalName: "Outsider", avatarUrl: null };

    const memberSession = db.createSession(memberUser, "tok-m");
    const outsiderSession = db.createSession(outsiderUser, "tok-o");

    db.recordPlayHistory(
      memberUser.id,
      {
        encoded: "",
        identifier: "sec-t1",
        title: "Secret Song",
        author: "Secret Artist",
        duration: 180_000,
        uri: null,
        artworkUrl: null,
        sourceName: "youtube",
        isStream: false,
      },
      null,
      0,
      { guildId, username: "Member" }
    );

    const membersMap = new Map([[memberUser.id, makeMember(memberUser.id)]]);
    const mockGuild = {
      id: guildId,
      name: "Private Guild",
      ownerId: "u-owner",
      members: {
        cache: {
          get: (id: string) => membersMap.get(id),
          has: (id: string) => membersMap.has(id),
        },
        fetch: async (id: string) => membersMap.get(id) ?? null,
      },
      voiceStates: { cache: new Map() },
    };

    const internal = bot as unknown as {
      client: {
        guilds: {
          cache: {
            get: (id: string) => typeof mockGuild | undefined;
            values: () => IterableIterator<typeof mockGuild>;
          };
        };
      };
    };
    const prevGet = internal.client.guilds.cache.get;
    const prevValues = internal.client.guilds.cache.values;

    try {
      internal.client.guilds.cache.get = (id: string) => (id === guildId ? mockGuild : undefined);
      internal.client.guilds.cache.values = () => [mockGuild].values();

      const outsiderCookie = `${SESSION_COOKIE_NAME}=${createSignedSessionCookie(outsiderSession.id)}`;
      const memberCookie = `${SESSION_COOKIE_NAME}=${createSignedSessionCookie(memberSession.id)}`;

      // Outsider blocked across all guild Wrapped endpoints even though accessRoleIds is empty
      const resStats = await app.request(`/api/stats?scope=guild&guildId=${guildId}`, {
        headers: { Cookie: outsiderCookie },
      });
      expect(resStats.status).toBe(403);

      const resPng = await app.request(`/api/stats/card.png?scope=guild&guildId=${guildId}`, {
        headers: { Cookie: outsiderCookie },
      });
      expect(resPng.status).toBe(403);

      const resDm = await app.request("/api/stats/send-dm", {
        method: "POST",
        headers: { Cookie: outsiderCookie, "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "guild", guildId }),
      });
      expect(resDm.status).toBe(403);

      // Actual member succeeds
      const okStats = await app.request(`/api/stats?scope=guild&guildId=${guildId}`, {
        headers: { Cookie: memberCookie },
      });
      expect(okStats.status).toBe(200);
      const data = (await okStats.json()) as { totalPlays: number };
      expect(data.totalPlays).toBe(1);

      // Logout disconnects any active WS socket for that session
      let closedCode: number | null = null;
      const fakeWs = {
        send: () => {},
        close: (code?: number) => {
          closedCode = code ?? 1000;
        },
      };
      const wsClients = (wsHub as unknown as { clients: Map<unknown, { session: typeof memberSession; selectedGuildId: string | null }> }).clients;
      wsClients.set(fakeWs, { session: memberSession, selectedGuildId: guildId });

      const logoutRes = await app.request("/api/auth/logout", {
        method: "POST",
        headers: { Cookie: memberCookie },
      });
      expect(logoutRes.status).toBe(200);
      expect(closedCode).toBe(4001);
      expect(wsClients.has(fakeWs)).toBe(false);
    } finally {
      internal.client.guilds.cache.get = prevGet;
      internal.client.guilds.cache.values = prevValues;
    }
  });

  test("WS enforces guild access on findInitialGuildForUser/getLyrics, blocks Tier 1 DJ bypass, and stops updatePreferences guild mutation", async () => {
    const guildA = "ws-guild-a";
    const guildB = "ws-guild-b";
    db.updateGuildSettings(guildA, { accessRoleIds: ["vip-role"], pauseOnEmpty: true, pauseOnEmptySeconds: 0 });
    db.updateGuildSettings(guildB, { djRoleId: "dj-role", pauseOnEmpty: true, pauseOnEmptySeconds: 15 });

    const user = { id: "u-tier1", username: "tier1", globalName: "Tier 1", avatarUrl: null };
    const session = db.createSession(user, "tok-t1");

    const membersA = new Map([[user.id, makeMember(user.id, { vcId: "vc-a" })]]); // no vip-role
    const membersB = new Map([
      [user.id, makeMember(user.id, { vcId: "vc-b" })],
      ["other-listener", makeMember("other-listener", { vcId: "vc-b" })], // user is NOT alone in VC
    ]);

    const mockGuildA = {
      id: guildA,
      name: "Restricted A",
      ownerId: "owner-a",
      channels: { cache: new Map() },
      members: {
        cache: { get: (id: string) => membersA.get(id), has: (id: string) => membersA.has(id) },
        fetch: async (id: string) => membersA.get(id) ?? null,
      },
      voiceStates: { cache: new Map([[user.id, { channelId: "vc-a" }]]) },
    };
    const mockGuildB = {
      id: guildB,
      name: "DJ Only B",
      ownerId: "owner-b",
      channels: {
        cache: new Map([
          [
            "vc-b",
            {
              isVoiceBased: () => true,
              members: {
                filter: (fn: (m: ReturnType<typeof makeMember>) => boolean) => {
                  const arr = [...membersB.values()].filter(fn);
                  return {
                    size: arr.length,
                    has: (id: string) => arr.some((m) => m.id === id),
                  };
                },
              },
            },
          ],
        ]),
      },
      members: {
        cache: { get: (id: string) => membersB.get(id), has: (id: string) => membersB.has(id) },
        fetch: async (id: string) => membersB.get(id) ?? null,
      },
      voiceStates: { cache: new Map([[user.id, { channelId: "vc-b" }]]) },
    };

    const internalBot = bot as unknown as {
      client: {
        guilds: {
          cache: {
            get: (id: string) => typeof mockGuildA | typeof mockGuildB | undefined;
            values: () => IterableIterator<typeof mockGuildA | typeof mockGuildB>;
          };
        };
      };
    };
    const prevGet = internalBot.client.guilds.cache.get;
    const prevValues = internalBot.client.guilds.cache.values;

    try {
      internalBot.client.guilds.cache.get = (id: string) =>
        id === guildA ? mockGuildA : id === guildB ? mockGuildB : undefined;
      internalBot.client.guilds.cache.values = () => [mockGuildA, mockGuildB].values();

      const hubInternal = wsHub as unknown as {
        clients: Map<unknown, { session: typeof session; selectedGuildId: string | null }>;
        findInitialGuildForUser: (userId: string, preferred?: string | null) => string | null;
        handleMessage: (ws: unknown, msg: unknown) => Promise<void>;
      };

      // findInitialGuildForUser skips guildA (no vip-role) and picks guildB
      expect(hubInternal.findInitialGuildForUser(user.id, guildA)).toBe(guildB);

      const sentPayloads: { type: string; level?: string; message?: string }[] = [];
      const fakeWs = {
        send: (raw: string) => {
          sentPayloads.push(JSON.parse(raw));
        },
      };
      hubInternal.clients.set(fakeWs, { session, selectedGuildId: guildB });

      // Non-DJ Tier 1 listener blocked from playTrack, playPrevious, restoreSession, seek
      const origError = console.error;
      console.error = () => {};
      try {
        // Cross-guild getLyrics rejected
        await hubInternal.handleMessage(fakeWs, { type: "getLyrics", guildId: guildA });
        expect(sentPayloads.at(-1)?.level).toBe("error");

        for (const msg of [
          { type: "playTrack", guildId: guildB, index: 0 },
          { type: "playPrevious", guildId: guildB, index: 0 },
          { type: "restoreSession", guildId: guildB },
          { type: "seek", guildId: guildB, position: 1000 },
        ]) {
          sentPayloads.length = 0;
          await hubInternal.handleMessage(fakeWs, msg);
          expect(sentPayloads.at(-1)?.level).toBe("error");
          expect(sentPayloads.at(-1)?.message).toContain("Requires Manage Server, DJ role");
        }
      } finally {
        console.error = origError;
      }

      // updatePreferences cannot mutate guild_settings
      await hubInternal.handleMessage(fakeWs, {
        type: "updatePreferences",
        preferences: { pauseOnEmpty: false, pauseOnEmptySeconds: 299 },
      });
      const afterGuildB = db.getGuildSettings(guildB);
      expect(afterGuildB.pauseOnEmpty).toBe(true);
      expect(afterGuildB.pauseOnEmptySeconds).toBe(15);

      hubInternal.clients.delete(fakeWs);
    } finally {
      internalBot.client.guilds.cache.get = prevGet;
      internalBot.client.guilds.cache.values = prevValues;
    }
  });

  test("deduplicates concurrent OAuth2 token refreshes in fetchDiscordUserGuilds", async () => {
    const prevId = config.discordClientId;
    const prevSecret = config.discordClientSecret;
    const prevOAuth = config.hasOAuthConfig;
    const prevFetch = globalThis.fetch;

    let refreshCalls = 0;
    let guildsCalls = 0;
    let markRefreshStarted!: () => void;
    const refreshStarted = new Promise<void>((resolve) => {
      markRefreshStarted = resolve;
    });
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });

    try {
      config.discordClientId = "test-client-id";
      config.discordClientSecret = "test-client-secret";
      config.hasOAuthConfig = true;

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/oauth2/token")) {
          refreshCalls += 1;
          markRefreshStarted();
          await refreshGate;
          return new Response(
            JSON.stringify({
              access_token: "fresh-access-tok",
              refresh_token: "fresh-refresh-tok",
              expires_in: 3600,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.endsWith("/users/@me/guilds")) {
          guildsCalls += 1;
          return new Response(
            JSON.stringify([{ id: "g1", name: "Test Guild", icon: null, permissions: "0" }]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("Not Found", { status: 404 });
      }) as typeof fetch;

      const user = { id: "u-oauth-dedup", username: "dedup", globalName: null, avatarUrl: null };
      clearGuildCacheForUser(user.id);
      const session = db.createSession(user, "expired-tok", 60_000, {
        refreshToken: "single-use-refresh-1",
        tokenExpiresAt: Date.now() - 1000,
      });

      const p1 = fetchDiscordUserGuilds({ ...session }, db);
      const p2 = fetchDiscordUserGuilds({ ...session }, db);
      await refreshStarted;
      releaseRefresh();
      const [r1, r2] = await Promise.all([p1, p2]);

      expect(refreshCalls).toBe(1);
      expect(guildsCalls).toBe(1);
      expect(r1).toHaveLength(1);
      expect(r2).toHaveLength(1);
      expect(db.getSession(session.id)?.accessToken).toBe("fresh-access-tok");
      expect(db.getSession(session.id)?.refreshToken).toBe("fresh-refresh-tok");
    } finally {
      config.discordClientId = prevId;
      config.discordClientSecret = prevSecret;
      config.hasOAuthConfig = prevOAuth;
      globalThis.fetch = prevFetch;
    }
  });

  test("sets standard security headers and toggles CSP frame-ancestors for Discord Activities", async () => {
    const prevActivity = config.discordActivityEnabled;
    try {
      config.discordActivityEnabled = false;
      const res = await app.request("/api/health");
      expect(res.status).toBe(200);
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
      expect(res.headers.get("X-Frame-Options")).toBe("DENY");
      expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
      expect(res.headers.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");

      config.discordActivityEnabled = true;
      const embedRes = await app.request("/api/health");
      expect(embedRes.status).toBe(200);
      expect(embedRes.headers.get("X-Frame-Options")).toBeNull();
      const csp = embedRes.headers.get("Content-Security-Policy") ?? "";
      expect(csp).toContain("https://discord.com");
      expect(csp).toContain("https://*.discordsays.com");
      expect(csp).not.toContain("frame-ancestors 'none'");
    } finally {
      config.discordActivityEnabled = prevActivity;
    }
  });

  test("rate limits /api/setup/status after 60 rapid requests per client IP with 429 and Retry-After", async () => {
    const clientIp = "198.51.100.77";
    for (let i = 0; i < 60; i++) {
      const res = await app.request("/api/setup/status", {
        headers: { "x-forwarded-for": clientIp },
      });
      expect(res.status).not.toBe(429);
    }

    const limited = await app.request("/api/setup/status", {
      headers: { "x-forwarded-for": clientIp },
    });
    expect(limited.status).toBe(429);
    const retryAfter = Number.parseInt(limited.headers.get("Retry-After") ?? "0", 10);
    expect(retryAfter).toBeGreaterThanOrEqual(1);

    // Distinct IP is not blocked
    const otherIp = await app.request("/api/setup/status", {
      headers: { "x-forwarded-for": "198.51.100.78" },
    });
    expect(otherIp.status).not.toBe(429);
  });

  test("authenticates /api/me with Authorization Bearer signed session token", async () => {
    const user = { id: "u-bearer", username: "bearer", globalName: "Bearer User", avatarUrl: null };
    const session = db.createSession(user, "tok-bearer");
    const signedToken = createSignedSessionCookie(session.id);

    const okRes = await app.request("/api/me", {
      headers: { Authorization: `Bearer ${signedToken}` },
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { authenticated: boolean; user: { id: string } };
    expect(body.authenticated).toBe(true);
    expect(body.user.id).toBe(user.id);

    const badRes = await app.request("/api/me", {
      headers: { Authorization: "Bearer invalid.token" },
    });
    expect(badRes.status).toBe(401);
  });

  test("enforces cross-guild IDOR 403 guards and period validation on /api/stats/whoknows and /api/stats/leaderboard", async () => {
    const guildId = "sec-guild-wk-lb";
    const memberUser = { id: "u-wk-member", username: "wkmember", globalName: "WK Member", avatarUrl: null };
    const outsiderUser = { id: "u-wk-outsider", username: "wkout", globalName: "WK Outsider", avatarUrl: null };

    const memberSession = db.createSession(memberUser, "tok-wkm");
    const outsiderSession = db.createSession(outsiderUser, "tok-wko");

    db.recordPlayHistory(
      memberUser.id,
      {
        encoded: "",
        identifier: "wk-sec-1",
        title: "Guard Track",
        author: "Guard Artist",
        duration: 180_000,
        uri: null,
        artworkUrl: null,
        sourceName: "youtube",
        isStream: false,
      },
      null,
      0,
      { guildId, username: "WK Member" }
    );

    const membersMap = new Map([[memberUser.id, makeMember(memberUser.id)]]);
    const mockGuild = {
      id: guildId,
      name: "WK Guild",
      ownerId: "u-owner",
      members: {
        cache: {
          get: (id: string) => membersMap.get(id),
          has: (id: string) => membersMap.has(id),
        },
        fetch: async (id: string) => membersMap.get(id) ?? null,
      },
      voiceStates: { cache: new Map() },
    };

    const internal = bot as unknown as {
      client: {
        guilds: {
          cache: {
            get: (id: string) => typeof mockGuild | undefined;
            values: () => IterableIterator<typeof mockGuild>;
          };
        };
      };
    };
    const prevGet = internal.client.guilds.cache.get;
    const prevValues = internal.client.guilds.cache.values;

    try {
      internal.client.guilds.cache.get = (id: string) => (id === guildId ? mockGuild : undefined);
      internal.client.guilds.cache.values = () => [mockGuild].values();

      const outsiderCookie = `${SESSION_COOKIE_NAME}=${createSignedSessionCookie(outsiderSession.id)}`;
      const memberCookie = `${SESSION_COOKIE_NAME}=${createSignedSessionCookie(memberSession.id)}`;

      expect(
        (
          await app.request(`/api/stats/whoknows?guildId=${guildId}&artist=Guard+Artist`, {
            headers: { Cookie: outsiderCookie },
          })
        ).status
      ).toBe(403);

      expect(
        (
          await app.request(`/api/stats/leaderboard?guildId=${guildId}&period=all`, {
            headers: { Cookie: outsiderCookie },
          })
        ).status
      ).toBe(403);

      expect(
        (
          await app.request(`/api/stats/leaderboard?guildId=${guildId}&period=week`, {
            headers: { Cookie: memberCookie },
          })
        ).status
      ).toBe(400);

      const wkOk = await app.request(`/api/stats/whoknows?guildId=${guildId}&artist=Guard+Artist`, {
        headers: { Cookie: memberCookie },
      });
      expect(wkOk.status).toBe(200);
      expect(((await wkOk.json()) as { totalPlays: number }).totalPlays).toBe(1);

      const lbOk = await app.request(`/api/stats/leaderboard?guildId=${guildId}&period=month`, {
        headers: { Cookie: memberCookie },
      });
      expect(lbOk.status).toBe(200);
      expect(((await lbOk.json()) as { period: string; totalPlays: number }).period).toBe("month");
    } finally {
      internal.client.guilds.cache.get = prevGet;
      internal.client.guilds.cache.values = prevValues;
    }
  });

  test("rejects disallowed hosts and SVG responses on /api/artwork", async () => {
    const disallowedRes = await app.request(
      `/api/artwork?url=${encodeURIComponent("https://example.com/evil.png")}`
    );
    expect(disallowedRes.status).toBe(400);

    const prevFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', {
          status: 200,
          headers: { "Content-Type": "image/svg+xml" },
        })) as typeof fetch;

      const svgRes = await app.request(
        `/api/artwork?url=${encodeURIComponent("https://i.ytimg.com/vi/abc/hqdefault.jpg")}`
      );
      expect(svgRes.status).toBe(400);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  test("guards /api/system/export and /api/system/import with owner and Bot Owner checks", async () => {
    const guildId = "sec-guild-backup";
    const userRegular = { id: "u-bkp-regular", username: "reg", globalName: "Regular", avatarUrl: null };
    const userGuildOwner = { id: "u-bkp-gowner", username: "gowner", globalName: "Guild Owner", avatarUrl: null };
    const userBotOwner = { id: "u-bkp-bowner", username: "bowner", globalName: "Bot Owner", avatarUrl: null };

    const regCookie = `${SESSION_COOKIE_NAME}=${createSignedSessionCookie(db.createSession(userRegular, "t-reg").id)}`;
    const gOwnerCookie = `${SESSION_COOKIE_NAME}=${createSignedSessionCookie(db.createSession(userGuildOwner, "t-go").id)}`;
    const bOwnerCookie = `${SESSION_COOKIE_NAME}=${createSignedSessionCookie(db.createSession(userBotOwner, "t-bo").id)}`;

    const mockGuild = {
      id: guildId,
      name: "Backup Guild",
      ownerId: userGuildOwner.id,
      members: { cache: new Map(), fetch: async () => null },
      voiceStates: { cache: new Map() },
    };

    const internal = bot as unknown as {
      botOwnerIds: Set<string>;
      client: {
        guilds: {
          cache: {
            get: (id: string) => typeof mockGuild | undefined;
            values: () => IterableIterator<typeof mockGuild>;
          };
        };
      };
    };
    const prevGet = internal.client.guilds.cache.get;
    const prevValues = internal.client.guilds.cache.values;
    const prevOwnerUserId = config.ownerUserId;

    try {
      internal.client.guilds.cache.get = (id: string) => (id === guildId ? mockGuild : undefined);
      internal.client.guilds.cache.values = () => [mockGuild].values();
      internal.botOwnerIds.add(userBotOwner.id);
      config.ownerUserId = null;

      // GET /api/system/export
      expect((await app.request("/api/system/export")).status).toBe(401);
      expect((await app.request("/api/system/export", { headers: { Cookie: regCookie } })).status).toBe(403);
      expect(
        (await app.request("/api/system/export?includeCredentials=1", { headers: { Cookie: gOwnerCookie } })).status
      ).toBe(403);

      const gOwnerExport = await app.request("/api/system/export?includeCredentials=0", {
        headers: { Cookie: gOwnerCookie },
      });
      expect(gOwnerExport.status).toBe(200);
      const gOwnerJson = (await gOwnerExport.json()) as { format: string; includesCredentials: boolean };
      expect(gOwnerJson.format).toBe("cadence-backup");
      expect(gOwnerJson.includesCredentials).toBe(false);

      const bOwnerExport = await app.request("/api/system/export?includeCredentials=1", {
        headers: { Cookie: bOwnerCookie },
      });
      expect(bOwnerExport.status).toBe(200);
      const bOwnerJson = (await bOwnerExport.json()) as { format: string };
      expect(bOwnerJson.format).toBe("cadence-backup");

      // POST /api/system/import
      const validBundle = {
        format: "cadence-backup",
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        appVersion: "0.4.3",
        includesCredentials: false,
        includesHistory: true,
        data: { guildSettings: [] },
      };

      expect(
        (
          await app.request("/api/system/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bundle: validBundle }),
          })
        ).status
      ).toBe(401);

      expect(
        (
          await app.request("/api/system/import", {
            method: "POST",
            headers: { Cookie: regCookie, "Content-Type": "application/json" },
            body: JSON.stringify({ bundle: validBundle }),
          })
        ).status
      ).toBe(403);

      expect(
        (
          await app.request("/api/system/import", {
            method: "POST",
            headers: { Cookie: gOwnerCookie, "Content-Type": "application/json" },
            body: JSON.stringify({ bundle: validBundle, includeCredentials: true }),
          })
        ).status
      ).toBe(403);

      expect(
        (
          await app.request("/api/system/import", {
            method: "POST",
            headers: { Cookie: bOwnerCookie, "Content-Type": "application/json" },
            body: JSON.stringify({ bundle: { format: "invalid" } }),
          })
        ).status
      ).toBe(400);

      const okImport = await app.request("/api/system/import", {
        method: "POST",
        headers: { Cookie: gOwnerCookie, "Content-Type": "application/json" },
        body: JSON.stringify({ bundle: validBundle, mode: "merge", includeCredentials: false }),
      });
      expect(okImport.status).toBe(200);
      expect(((await okImport.json()) as { ok: boolean }).ok).toBe(true);
    } finally {
      internal.botOwnerIds.delete(userBotOwner.id);
      internal.client.guilds.cache.get = prevGet;
      internal.client.guilds.cache.values = prevValues;
      config.ownerUserId = prevOwnerUserId;
    }
  });

  test("guards /api/setup/import when locked or missing SETUP_TOKEN and returns prefill without completing setup", async () => {
    const prevNeedsSetup = config.needsSetup;
    const prevSetupToken = config.setupToken;
    const validBundle = {
      format: "cadence-backup",
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      appVersion: "0.4.3",
      includesCredentials: true,
      includesHistory: true,
      data: {
        appConfig: {
          dashboardUrl: "https://wizard.example.com",
          botPrefix: "!",
          defaultSearchSource: "ytmsearch",
          discordToken: "wiz-token",
          discordClientId: "123456789012345678",
          discordClientSecret: "wiz-secret",
          setupCompleted: true,
        },
        guildSettings: [],
      },
    };

    try {
      // Locked setup rejects import
      config.needsSetup = false;
      config.setupToken = "";
      expect(
        (
          await app.request("/api/setup/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bundle: validBundle }),
          })
        ).status
      ).toBe(403);

      // Unlocked setup with SETUP_TOKEN rejects missing/wrong token
      config.needsSetup = true;
      config.setupToken = "super-setup-pass";
      expect(
        (
          await app.request("/api/setup/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bundle: validBundle }),
          })
        ).status
      ).toBe(403);

      expect(
        (
          await app.request("/api/setup/import", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-setup-token": "wrong-pass" },
            body: JSON.stringify({ bundle: validBundle }),
          })
        ).status
      ).toBe(403);

      // Valid token + valid bundle succeeds, returns prefill, and keeps needsSetup true
      const okRes = await app.request("/api/setup/import", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-setup-token": "super-setup-pass" },
        body: JSON.stringify({ bundle: validBundle, includeCredentials: true }),
      });
      expect(okRes.status).toBe(200);
      const body = (await okRes.json()) as {
        ok: boolean;
        prefill?: { dashboardUrl?: string; botPrefix?: string; botToken?: string };
      };
      expect(body.ok).toBe(true);
      expect(body.prefill?.dashboardUrl).toBe("https://wizard.example.com");
      expect(body.prefill?.botPrefix).toBe("!");
      expect(body.prefill?.botToken).toBe("wiz-token");
      expect(config.needsSetup).toBe(true);
      expect(db.getAppConfig()?.setupCompleted).toBe(false);
    } finally {
      config.needsSetup = prevNeedsSetup;
      config.setupToken = prevSetupToken;
    }
  });
});
