import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "discord.js";
import type { Player, Track } from "lavalink-client";

const tempDir = mkdtempSync(join(tmpdir(), "cadence-audio-cache-test-"));
process.env.DATA_DIR = tempDir;

const { CadenceDatabase } = await import("../server/db");
const { NextTrackAudioCache, selectBestAudioFormat } = await import("../server/audioCache");
const { MusicService, trackToDTO } = await import("../server/music");
const { createWebApp } = await import("../server/web");

function makeMockClient(): Client {
  return {
    user: {
      id: "bot-1",
      username: "Cadence",
      globalName: "Cadence",
      displayAvatarURL: () => "https://example.com/bot.png",
    },
    guilds: {
      cache: {
        get: () => undefined,
      },
    },
  } as unknown as Client;
}

describe("NextTrackAudioCache & signed Range audio endpoint", () => {
  let db: InstanceType<typeof CadenceDatabase>;
  const createdMusicServices: InstanceType<typeof MusicService>[] = [];

  beforeAll(() => {
    db = new CadenceDatabase(tempDir);
  });

  afterAll(async () => {
    await Promise.all(createdMusicServices.map((m) => m.destroy().catch(() => {})));
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  test("HMAC signKey/verifyKey accepts valid signatures and rejects tampered keys or sigs", () => {
    const cache = new NextTrackAudioCache({ internalCallbackUrl: "http://127.0.0.1:8000" });
    const sig = cache.signKey("dQw4w9WgXcQ");

    expect(cache.verifyKey("dQw4w9WgXcQ", sig)).toBe(true);
    expect(cache.verifyKey("dQw4w9WgXcQ", sig.toUpperCase())).toBe(true);
    expect(cache.verifyKey("otherVideo1", sig)).toBe(false);
    expect(cache.verifyKey("dQw4w9WgXcQ", `${sig.slice(0, -1)}${sig.endsWith("0") ? "1" : "0"}`)).toBe(
      false
    );
    expect(cache.verifyKey("dQw4w9WgXcQ", "")).toBe(false);
    expect(cache.verifyKey("", sig)).toBe(false);
    expect(cache.verifyKey("dQw4w9WgXcQ", "not-hex-signature")).toBe(false);
    expect(cache.buildSignedUrl("dQw4w9WgXcQ")).toBe(
      `http://127.0.0.1:8000/api/internal/audio-cache/dQw4w9WgXcQ?sig=${sig}`
    );
  });

  test("selectBestAudioFormat prefers opus webm (251 > 250 > 249) then mp4 (140) within maxBytes", () => {
    const pickedOpus = selectBestAudioFormat(
      [
        { itag: 140, mimeType: "audio/mp4", bitrate: 128000, url: "https://example.com/140", contentLength: "5000" },
        { itag: 249, mimeType: 'audio/webm; codecs="opus"', bitrate: 50000, url: "https://example.com/249", contentLength: "2000" },
        { itag: 251, mimeType: 'audio/webm; codecs="opus"', bitrate: 160000, url: "https://example.com/251", contentLength: "6000" },
        { itag: 250, mimeType: 'audio/webm; codecs="opus"', bitrate: 70000, url: "https://example.com/250", contentLength: "3000" },
      ],
      10_000
    );
    expect(pickedOpus?.itag).toBe(251);
    expect(pickedOpus?.contentType).toBe("audio/webm");

    // Skips 251 when oversized or missing URL, falls back to 250 -> 140
    const pickedMp4 = selectBestAudioFormat(
      [
        { itag: 251, mimeType: 'audio/webm; codecs="opus"', bitrate: 160000, url: "https://example.com/251", contentLength: "25000" },
        { itag: 250, mimeType: 'audio/webm; codecs="opus"', bitrate: 70000 },
        { itag: 248, mimeType: 'video/webm; codecs="vp9"', bitrate: 1000000, url: "https://example.com/248", contentLength: "4000" },
        { itag: 140, mimeType: "audio/mp4", bitrate: 128000, url: "https://example.com/140", contentLength: "5000" },
      ],
      10_000
    );
    expect(pickedMp4?.itag).toBe(140);
    expect(pickedMp4?.contentType).toBe("audio/mp4");
  });

  test("LRU and byte-cap eviction enforce maxEntries, maxTotalBytes, and TTL", async () => {
    const cache = new NextTrackAudioCache({
      maxTotalBytes: 10,
      maxEntries: 3,
      maxSingleEntryBytes: 6,
      ttlMs: 15,
    });

    expect(cache.storeEntry("oversize123", new Uint8Array(7), "audio/webm")).toBeNull();

    cache.storeEntry("vid00000001", new Uint8Array([1, 2, 3, 4]), "audio/webm");
    cache.storeEntry("vid00000002", new Uint8Array([5, 6, 7, 8]), "audio/webm");
    // Touch vid1 so vid2 becomes least recently used
    expect(cache.getEntry("vid00000001")).not.toBeNull();
    // Adding 4 bytes (total would be 12 > 10) must evict vid2 first
    cache.storeEntry("vid00000003", new Uint8Array([9, 10, 11, 12]), "audio/webm");

    expect(cache.getEntry("vid00000002")).toBeNull();
    expect(cache.getEntry("vid00000001")).not.toBeNull();
    expect(cache.getEntry("vid00000003")).not.toBeNull();
    expect(cache.totalBytes).toBe(8);

    // Wait past TTL and verify expired entries are evicted on getEntry
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(cache.getEntry("vid00000001")).toBeNull();
    expect(cache.getEntry("vid00000003")).toBeNull();
    expect(cache.totalBytes).toBe(0);

    // Enforce maxEntries = 3 when adding smaller entries
    const capCache = new NextTrackAudioCache({
      maxTotalBytes: 100,
      maxEntries: 2,
      maxSingleEntryBytes: 50,
    });
    capCache.storeEntry("a1111111111", new Uint8Array([1]), "audio/webm");
    capCache.storeEntry("b2222222222", new Uint8Array([2]), "audio/webm");
    capCache.storeEntry("c3333333333", new Uint8Array([3]), "audio/webm");
    expect(capCache.entryCount).toBe(2);
    expect(capCache.getEntry("a1111111111")).toBeNull();
    expect(capCache.getEntry("b2222222222")).not.toBeNull();
    expect(capCache.getEntry("c3333333333")).not.toBeNull();

    cache.clear();
    expect(cache.entryCount).toBe(0);
    expect(cache.totalBytes).toBe(0);
  });

  test("HTTP /api/internal/audio-cache/:key validates signature and serves 200/206/416/HEAD", async () => {
    const music = new MusicService(makeMockClient(), db);
    createdMusicServices.push(music);

    const payload = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    music.audioCache.storeEntry("dQw4w9WgXcQ", payload, "audio/webm");
    const sig = music.audioCache.signKey("dQw4w9WgXcQ");

    const mockBot = {
      music,
      isReady: () => true,
      isBotOwner: () => false,
      isAnyGuildOwner: () => false,
      getBotMeta: () => ({}),
      probeLavalink: async () => false,
    };
    const mockWsHub = {
      handleUpgrade: () => () => new Response(null, { status: 404 }),
      disconnectSession: () => {},
      broadcastMeta: () => {},
    };
    const app = createWebApp(mockBot as never, db, mockWsHub as never);

    // Missing/bad signature -> 403
    const badSig = await app.request("http://localhost/api/internal/audio-cache/dQw4w9WgXcQ?sig=deadbeef");
    expect(badSig.status).toBe(403);

    // Valid signature, missing key -> 404
    const missingSig = music.audioCache.signKey("missing1234");
    const notFound = await app.request(
      `http://localhost/api/internal/audio-cache/missing1234?sig=${missingSig}`
    );
    expect(notFound.status).toBe(404);

    // Full GET -> 200
    const full = await app.request(
      `http://localhost/api/internal/audio-cache/dQw4w9WgXcQ?sig=${sig}`
    );
    expect(full.status).toBe(200);
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(full.headers.get("content-type")).toBe("audio/webm");
    expect(full.headers.get("content-length")).toBe("10");
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(payload);

    // HEAD -> 200 with empty body
    const headRes = await app.request(
      `http://localhost/api/internal/audio-cache/dQw4w9WgXcQ?sig=${sig}`,
      { method: "HEAD" }
    );
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get("content-length")).toBe("10");
    expect((await headRes.arrayBuffer()).byteLength).toBe(0);

    // Partial Range -> 206
    const partial = await app.request(
      `http://localhost/api/internal/audio-cache/dQw4w9WgXcQ?sig=${sig}`,
      { headers: { Range: "bytes=2-5" } }
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(partial.headers.get("content-length")).toBe("4");
    expect(new Uint8Array(await partial.arrayBuffer())).toEqual(new Uint8Array([2, 3, 4, 5]));

    // Suffix Range -> 206
    const suffix = await app.request(
      `http://localhost/api/internal/audio-cache/dQw4w9WgXcQ?sig=${sig}`,
      { headers: { Range: "bytes=-3" } }
    );
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get("content-range")).toBe("bytes 7-9/10");
    expect(new Uint8Array(await suffix.arrayBuffer())).toEqual(new Uint8Array([7, 8, 9]));

    // Invalid Range -> 416
    const outOfRange = await app.request(
      `http://localhost/api/internal/audio-cache/dQw4w9WgXcQ?sig=${sig}`,
      { headers: { Range: "bytes=20-30" } }
    );
    expect(outOfRange.status).toBe(416);
    expect(outOfRange.headers.get("content-range")).toBe("bytes */10");
  });

  test("trackToDTO preserves originalEncoded and trackError falls back silently to originalEncoded", async () => {
    const toasts: { level: string; msg: string }[] = [];
    const music = new MusicService(makeMockClient(), db, undefined, (_g, level, msg) => {
      toasts.push({ level, msg });
    });
    createdMusicServices.push(music);

    music.audioCache.storeEntry("dQw4w9WgXcQ", new Uint8Array([1, 2, 3]), "audio/webm");

    const playCalls: unknown[] = [];
    const cachedTrack = {
      encoded: "HTTP_CACHE_ENCODED",
      info: {
        identifier: "dQw4w9WgXcQ",
        title: "Never Gonna Give You Up",
        author: "Rick Astley",
        duration: 213_000,
        artworkUrl: null,
        uri: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        sourceName: "youtubemusic",
        isSeekable: true,
        isStream: false,
        isrc: null,
      },
      pluginInfo: {},
      requester: { id: "u-1", username: "User", avatarUrl: null },
      userData: {
        originalEncoded: "ORIG_YT_ENCODED",
        audioCacheKey: "dQw4w9WgXcQ",
      },
    } as unknown as Track;

    // trackToDTO must export originalEncoded so playlists/snapshots never persist ephemeral cache URLs
    const dto = trackToDTO(cachedTrack);
    expect(dto.encoded).toBe("ORIG_YT_ENCODED");

    const tracks: Track[] = [];
    const previous: Track[] = [];
    const mockPlayer = {
      guildId: "g-fallback",
      voiceChannelId: "vc-1",
      textChannelId: "tc-1",
      connected: true,
      playing: true,
      paused: false,
      position: 0,
      node: { connected: true },
      repeatMode: "off",
      queue: {
        current: cachedTrack,
        tracks,
        previous,
        add: async (item: Track | Track[], idx?: number) => {
          const list = Array.isArray(item) ? item : [item];
          if (typeof idx === "number" && idx >= 0 && idx < tracks.length) {
            tracks.splice(idx, 0, ...list);
          } else {
            tracks.push(...list);
          }
          return tracks.length;
        },
        splice: async (i: number, n: number) => tracks.splice(i, n),
        utils: { save: async () => {} },
      },
      play: async (opts?: { clientTrack?: Track }) => {
        playCalls.push(opts);
        if (opts?.clientTrack) {
          mockPlayer.queue.current = opts.clientTrack;
        }
        return mockPlayer;
      },
    } as unknown as Player;

    (music.manager as unknown as { players: Map<string, Player> }).players.set(
      "g-fallback",
      mockPlayer
    );

    // Emit trackError + loadFailed queueEnd as Lavalink does
    const origWarn = console.warn;
    console.warn = () => {};
    try {
      music.manager.emit("trackError", mockPlayer, cachedTrack, {
        type: "TrackExceptionEvent",
        guildId: "g-fallback",
        track: {} as never,
        exception: { message: "Connection refused", severity: "COMMON", cause: "" },
      });
      previous.unshift(cachedTrack);
      mockPlayer.queue.current = null;
      music.manager.emit("queueEnd", mockPlayer, cachedTrack, {
        type: "TrackEndEvent",
        guildId: "g-fallback",
        track: {} as never,
        reason: "loadFailed",
      });

      await Promise.resolve();
      await Promise.resolve();
    } finally {
      console.warn = origWarn;
    }

    expect(toasts.length).toBe(0);
    expect(cachedTrack.encoded).toBe("ORIG_YT_ENCODED");
    expect((cachedTrack.userData as Record<string, unknown>).originalEncoded).toBeUndefined();
    expect((cachedTrack.userData as Record<string, unknown>).audioCacheKey).toBeUndefined();
    expect(music.audioCache.getEntry("dQw4w9WgXcQ")).toBeNull();
    expect(playCalls.length).toBe(1);
    expect(playCalls[0]).toMatchObject({ clientTrack: cachedTrack, paused: false, noReplace: false });
  });

  test("preloadNextTracks Phase 2 caches upcoming YouTube audio and preserves metadata & originalEncoded", async () => {
    const music = new MusicService(makeMockClient(), db);
    createdMusicServices.push(music);

    const entry = music.audioCache.storeEntry("JM9u4nsGLSs", new Uint8Array([1, 2, 3, 4]), "audio/webm");
    expect(entry).not.toBeNull();

    const upcoming = {
      encoded: "ORIG_UPCOMING_YT",
      info: {
        identifier: "JM9u4nsGLSs",
        title: "Upcoming Song",
        author: "Artist",
        duration: 180_000,
        artworkUrl: null,
        uri: "https://music.youtube.com/watch?v=JM9u4nsGLSs",
        sourceName: "youtubemusic",
        isSeekable: true,
        isStream: false,
        isrc: null,
      },
      pluginInfo: {},
      requester: { id: "u-1", username: "User", avatarUrl: null },
      userData: {},
    } as unknown as Track;

    let searchedUrl = "";
    const mockPlayer = {
      guildId: "g-preload",
      voiceChannelId: "vc-1",
      textChannelId: "tc-1",
      connected: true,
      playing: true,
      paused: false,
      repeatMode: "off",
      node: {
        connected: true,
        search: async (q: { query: string }) => {
          searchedUrl = q.query;
          return {
            loadType: "track",
            tracks: [{ encoded: "HTTP_STREAM_ENCODED", info: { title: "cache" } }],
          };
        },
      },
      queue: {
        current: null,
        tracks: [upcoming],
        previous: [],
        utils: { save: async () => {} },
      },
    } as unknown as Player;

    (music.manager as unknown as { players: Map<string, Player> }).players.set(
      "g-preload",
      mockPlayer
    );

    await music.preloadNextTracks("g-preload");

    expect(searchedUrl).toContain("/api/internal/audio-cache/JM9u4nsGLSs?sig=");
    expect(upcoming.encoded).toBe("HTTP_STREAM_ENCODED");
    expect(upcoming.info.title).toBe("Upcoming Song");
    expect((upcoming.userData as Record<string, unknown>).originalEncoded).toBe("ORIG_UPCOMING_YT");
    expect((upcoming.userData as Record<string, unknown>).audioCacheKey).toBe("JM9u4nsGLSs");
    expect(trackToDTO(upcoming).encoded).toBe("ORIG_UPCOMING_YT");
  });
});
