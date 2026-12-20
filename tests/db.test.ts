import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "cadence-test-"));
process.env.DATA_DIR = tempDir;

const { CadenceDatabase } = await import("../server/db");
const {
  validateBackupBundle,
  summarizeBackupBundle,
  buildPersonalSettingsExport,
  buildServerSettingsExport,
  validateSettingsExport,
} = await import("../shared/backup");

describe("server/db (isolated SQLite)", () => {
  const db = new CadenceDatabase(tempDir);

  afterAll(() => {
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  test("guild settings defaults and empty VC / playnext updates", () => {
    const defaults = db.getGuildSettings("guild-1");
    expect(defaults.pauseOnEmpty).toBe(true);
    expect(defaults.pauseOnEmptySeconds).toBe(0);
    expect(defaults.emptyVcDisconnectMinutes).toBe(30);
    expect(defaults.ignoreDeafenedListeners).toBe(false);
    expect(defaults.defaultPlayNext).toBe(false);
    expect(defaults.relatedPlayNext).toBe(false);

    const updated = db.updateGuildSettings("guild-1", {
      pauseOnEmpty: true,
      pauseOnEmptySeconds: 45,
      emptyVcDisconnectMinutes: 60,
      ignoreDeafenedListeners: true,
      defaultPlayNext: true,
      relatedPlayNext: true,
    });
    expect(updated.pauseOnEmptySeconds).toBe(45);
    expect(updated.emptyVcDisconnectMinutes).toBe(60);
    expect(updated.ignoreDeafenedListeners).toBe(true);
    expect(updated.defaultPlayNext).toBe(true);
    expect(updated.relatedPlayNext).toBe(true);

    const clamped = db.updateGuildSettings("guild-1", {
      pauseOnEmptySeconds: 999,
      emptyVcDisconnectMinutes: 999,
    });
    expect(clamped.pauseOnEmptySeconds).toBe(300);
    expect(clamped.emptyVcDisconnectMinutes).toBe(120);
  });

  test("records and paginates play history with optional playlistName", () => {
    for (let i = 1; i <= 5; i++) {
      db.recordPlayHistory(
        "user-1",
        {
          encoded: "",
          identifier: `track-${i}`,
          title: `Track ${i}`,
          author: "Tester",
          duration: 180_000,
          uri: null,
          artworkUrl: null,
          sourceName: "youtube",
          isStream: false,
        },
        i <= 3 ? "Roadtrip Mix" : null
      );
    }

    expect(db.getPlayHistoryCount("user-1")).toBe(5);
    const page1 = db.getPlayHistory("user-1", 2, 0);
    const page2 = db.getPlayHistory("user-1", 2, 2);
    expect(page1).toHaveLength(2);
    expect(page2).toHaveLength(2);
    expect(page1[0].track.identifier).toBe("track-5");
    expect(page1[0].playlistName).toBeNull();
    expect(page2[1].playlistName).toBe("Roadtrip Mix");
  });

  test("updates stored dashboard domain without flipping setupCompleted or snapshotting secrets", () => {
    const updated = db.updateDashboardUrl("https://cadence.example.com/");
    expect(updated.dashboardUrl).toBe("https://cadence.example.com");
    expect(updated.setupCompleted).toBe(false);
    expect(updated.discordToken).toBe("");
    expect(updated.discordClientSecret).toBe("");
    const loaded = db.getAppConfig();
    expect(loaded?.dashboardUrl).toBe("https://cadence.example.com");
    expect(loaded?.setupCompleted).toBe(false);
  });

  test("prunes oldest play history rows when maxHistory is enforced and stores stuck timeout", () => {
    const uid = "prune-user";
    for (let i = 1; i <= 5; i++) {
      db.recordPlayHistory(
        uid,
        {
          encoded: "",
          identifier: `p-${i}`,
          title: `Prune Track ${i}`,
          author: "Tester",
          duration: 120_000,
          uri: null,
          artworkUrl: null,
          sourceName: "youtube",
          isStream: false,
        },
        null,
        3
      );
    }

    expect(db.getPlayHistoryCount(uid)).toBe(3);
    const remaining = db.getPlayHistory(uid, 10, 0);
    expect(remaining.map((r) => r.track.identifier)).toEqual(["p-5", "p-4", "p-3"]);

    const settingsClamp = db.updateGuildSettings("guild-max-history", { maxHistory: 99_999 });
    expect(settingsClamp.maxHistory).toBe(10000);

    const savedTimeout = db.updateTrackStuckTimeoutMs(35000);
    expect(savedTimeout.trackStuckTimeoutMs).toBe(35000);
    const clampedLow = db.updateTrackStuckTimeoutMs(500);
    expect(clampedLow.trackStuckTimeoutMs).toBe(5000);
    const clampedHigh = db.updateTrackStuckTimeoutMs(999_999);
    expect(clampedHigh.trackStuckTimeoutMs).toBe(60000);
  });

  test("persists accessibility, custom color, and i18n user preferences cleanly", () => {
    const prefs = db.updateUserPreferences("a11y-user", {
      customAccentHex: "#12ABEF",
      customBgHex: "#050608",
      customSurfaceHex: "#101218",
      highContrast: true,
      reducedMotion: true,
      textScale: 120,
      enhancedFocusRings: true,
      largerTouchTargets: true,
      longPressMs: 750,
      screenReaderAnnouncements: false,
      locale: "ja",
    });

    expect(prefs.customAccentHex).toBe("#12abef");
    expect(prefs.customBgHex).toBe("#050608");
    expect(prefs.customSurfaceHex).toBe("#101218");
    expect(prefs.highContrast).toBe(true);
    expect(prefs.reducedMotion).toBe(true);
    expect(prefs.textScale).toBe(120);
    expect(prefs.enhancedFocusRings).toBe(true);
    expect(prefs.largerTouchTargets).toBe(true);
    expect(prefs.longPressMs).toBe(750);
    expect(prefs.screenReaderAnnouncements).toBe(false);
    expect(prefs.locale).toBe("ja");

    const reloaded = db.getUserPreferences("a11y-user");
    expect(reloaded.textScale).toBe(120);
    expect(reloaded.longPressMs).toBe(750);
    expect(reloaded.locale).toBe("ja");

    const clampedLow = db.updateUserPreferences("a11y-user", { longPressMs: 50 });
    expect(clampedLow.longPressMs).toBe(200);
    const clampedHigh = db.updateUserPreferences("a11y-user", { longPressMs: 5000 });
    expect(clampedHigh.longPressMs).toBe(1200);
  });

  test("resets guild settings back to defaults cleanly", () => {
    db.updateGuildSettings("guild-reset", {
      prefix: "!",
      defaultVolume: 45,
      stay247: true,
      autoplay: true,
      defaultPlayNext: true,
      relatedPlayNext: true,
    });
    const reset = db.resetGuildSettings("guild-reset");
    expect(reset.defaultVolume).toBe(100);
    expect(reset.stay247).toBe(false);
    expect(reset.autoplay).toBe(false);
    expect(reset.defaultPlayNext).toBe(false);
    expect(reset.relatedPlayNext).toBe(false);
  });

  test("manages per-server community playlists with contributor attribution and guild isolation", () => {
    const alice = { id: "u-alice", username: "Alice", avatarUrl: "https://cdn.example/a.png" };
    const bob = { id: "u-bob", username: "Bob", avatarUrl: null };
    const trackA = {
      encoded: "",
      identifier: "dQw4w9WgXcQ",
      title: "Song A",
      author: "Artist A",
      duration: 210_000,
      uri: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      artworkUrl: null,
      sourceName: "youtube",
      isStream: false,
    };
    const trackB = {
      encoded: "",
      identifier: "9bZkp7q19f0",
      title: "Song B",
      author: "Artist B",
      duration: 195_000,
      uri: "https://www.youtube.com/watch?v=9bZkp7q19f0",
      artworkUrl: null,
      sourceName: "youtube",
      isStream: false,
    };

    const created = db.createGuildPlaylist("guild-comm-1", "Friday Chill", alice, [trackA]);
    expect(created.isCommunity).toBe(true);
    expect(created.guildId).toBe("guild-comm-1");
    expect(created.createdBy?.username).toBe("Alice");
    expect(created.tracks).toHaveLength(1);
    expect(created.tracks[0].addedBy?.username).toBe("Alice");
    expect(typeof created.tracks[0].addedAt).toBe("number");

    // Isolated per guild
    expect(db.getGuildPlaylists("guild-comm-2")).toHaveLength(0);

    // Bob adds Song B + duplicate Song A (skipped)
    const addRes = db.addTracksToGuildPlaylist("guild-comm-1", created.id, [trackA, trackB], bob);
    expect(addRes?.added).toBe(1);
    expect(addRes?.playlist.tracks).toHaveLength(2);
    expect(addRes?.playlist.tracks[0].addedBy?.username).toBe("Alice");
    expect(addRes?.playlist.tracks[1].addedBy?.username).toBe("Bob");

    // Reorder & rename
    const reordered = db.reorderGuildPlaylistTracks("guild-comm-1", created.id, 1, 0);
    expect(reordered?.tracks[0].identifier).toBe("9bZkp7q19f0");
    expect(reordered?.tracks[0].addedBy?.username).toBe("Bob");

    const renamed = db.renameGuildPlaylist("guild-comm-1", created.id, "Weekend Jams");
    expect(renamed?.name).toBe("Weekend Jams");

    // Remove track & delete
    const removed = db.removeTrackFromGuildPlaylist("guild-comm-1", created.id, 0);
    expect(removed?.removed.identifier).toBe("9bZkp7q19f0");
    expect(removed?.playlist.tracks).toHaveLength(1);
    expect(removed?.playlist.tracks[0].addedBy?.username).toBe("Alice");

    expect(db.deleteGuildPlaylist("guild-comm-1", created.id)).toBe(true);
    expect(db.getGuildPlaylists("guild-comm-1")).toHaveLength(0);
  });

  test("persists v0.2.18 guild settings (lyrics, vote-skip, fair queue, timezone, wrapped) and aggregates listening stats", () => {
    const updated = db.updateGuildSettings("guild-v18", {
      liveLyricsInChat: true,
      voteSkipEnabled: true,
      voteSkipPercent: 75,
      maxTracksPerUser: 5,
      fairQueue: true,
      timezone: "Asia/Tokyo",
      monthlyWrappedEnabled: true,
      monthlyWrappedChannelId: "chan-wrapped-1",
    });
    expect(updated.liveLyricsInChat).toBe(true);
    expect(updated.voteSkipEnabled).toBe(true);
    expect(updated.voteSkipPercent).toBe(75);
    expect(updated.maxTracksPerUser).toBe(5);
    expect(updated.fairQueue).toBe(true);
    expect(updated.timezone).toBe("Asia/Tokyo");
    expect(updated.monthlyWrappedEnabled).toBe(true);
    expect(updated.monthlyWrappedChannelId).toBe("chan-wrapped-1");

    // Clamping & invalid timezone fallback
    const clamped = db.updateGuildSettings("guild-v18", {
      voteSkipPercent: 5,
      maxTracksPerUser: 999,
      timezone: "Invalid/Zone",
    });
    expect(clamped.voteSkipPercent).toBe(10);
    expect(clamped.maxTracksPerUser).toBe(100);
    expect(clamped.timezone).toBe("Asia/Tokyo");

    // Record plays and aggregate server & user Wrapped stats
    const t1 = {
      encoded: "",
      identifier: "wrap-1",
      title: "Midnight City",
      author: "M83",
      duration: 243_000,
      uri: null,
      artworkUrl: null,
      sourceName: "youtube",
      isStream: false,
    };
    const t2 = {
      encoded: "",
      identifier: "wrap-2",
      title: "Blinding Lights",
      author: "The Weeknd",
      duration: 200_000,
      uri: null,
      artworkUrl: null,
      sourceName: "youtube",
      isStream: false,
    };
    db.recordPlayHistory("wrap-u1", t1, null, 0, { guildId: "guild-v18", username: "Alice" });
    db.recordPlayHistory("wrap-u1", t1, null, 0, { guildId: "guild-v18", username: "Alice" });
    db.recordPlayHistory("wrap-u2", t2, null, 0, { guildId: "guild-v18", username: "Bob" });

    const serverStats = db.getListeningStats({
      scope: "guild",
      period: "all",
      guildId: "guild-v18",
      timezone: "Asia/Tokyo",
    });
    expect(serverStats.totalPlays).toBe(3);
    expect(serverStats.topTracks[0].title).toBe("Midnight City");
    expect(serverStats.topTracks[0].plays).toBe(2);
    expect(serverStats.topArtists[0].name).toBe("M83");
    expect(serverStats.topListeners[0].username).toBe("Alice");
    expect(serverStats.topListeners[0].plays).toBe(2);

    const userStats = db.getListeningStats({
      scope: "user",
      period: "all",
      userId: "wrap-u1",
      timezone: "Asia/Tokyo",
    });
    expect(userStats.totalPlays).toBe(2);
    expect(userStats.uniqueTracks).toBe(1);
  });

  test("persists system timezone, v0.2.19 guild guardrails/settings, queue snapshots, and local playlist duplication", () => {
    // System timezone
    expect(db.getSystemTimezone()).toBe("UTC");
    const sysCfg = db.updateSystemTimezone("Asia/Jakarta");
    expect(sysCfg.systemTimezone).toBe("Asia/Jakarta");
    expect(db.getSystemTimezone()).toBe("Asia/Jakarta");

    // New guild inherits system timezone by default
    const defaults = db.getGuildSettings("guild-v19");
    expect(defaults.timezone).toBe("Asia/Jakarta");
    expect(defaults.liveLyricsRepostNewest).toBe(true);
    expect(defaults.ytmHideMusicVideos).toBe(false);
    expect(defaults.maxTrackDurationMinutes).toBe(0);
    expect(defaults.blacklistedTerms).toEqual([]);
    expect(defaults.requestChannelId).toBeNull();

    // Update v0.2.19 guild settings & verify clamping/deduplication
    const updated = db.updateGuildSettings("guild-v19", {
      liveLyricsRepostNewest: false,
      ytmHideMusicVideos: true,
      maxTrackDurationMinutes: 999,
      blacklistedTerms: ["  10 hours  ", "10 HOURS", "badArtist", ""],
      requestChannelId: "chan-req-1",
    });
    expect(updated.liveLyricsRepostNewest).toBe(false);
    expect(updated.ytmHideMusicVideos).toBe(true);
    expect(updated.maxTrackDurationMinutes).toBe(360);
    expect(updated.blacklistedTerms).toEqual(["10 hours", "badArtist"]);
    expect(updated.requestChannelId).toBe("chan-req-1");

    // Queue snapshots save / read / clear
    const snapTrack1 = {
      encoded: "enc-1",
      identifier: "snap-id-1",
      title: "Track One",
      author: "Artist One",
      duration: 180_000,
      uri: "https://youtu.be/snap-id-1",
      artworkUrl: null,
      sourceName: "youtube",
      isStream: false,
    };
    const snapTrack2 = {
      encoded: "enc-2",
      identifier: "snap-id-2",
      title: "Track Two",
      author: "Artist Two",
      duration: 210_000,
      uri: "https://youtu.be/snap-id-2",
      artworkUrl: null,
      sourceName: "youtube",
      isStream: false,
    };
    db.saveQueueSnapshot({
      guildId: "guild-v19",
      voiceChannelId: "vc-1",
      textChannelId: "tc-1",
      queueName: "Late Night Mix",
      current: snapTrack1,
      positionMs: 42_500,
      queue: [snapTrack2],
      previous: [],
      repeatMode: "queue",
      volume: 85,
    });
    const restored = db.getQueueSnapshot("guild-v19");
    expect(restored).not.toBeNull();
    expect(restored!.queueName).toBe("Late Night Mix");
    expect(restored!.current?.title).toBe("Track One");
    expect(restored!.positionMs).toBe(42_500);
    expect(restored!.queue.length).toBe(1);
    expect(restored!.repeatMode).toBe("queue");
    expect(restored!.volume).toBe(85);

    db.clearQueueSnapshot("guild-v19");
    expect(db.getQueueSnapshot("guild-v19")).toBeNull();

    // Duplicate a synced playlist as a detached local copy
    const created = db.createPlaylist("dup-user", "My Synced Mix");
    const { playlist: synced } = db.syncPlaylistTracks(
      "dup-user",
      created.id,
      [snapTrack1, snapTrack2],
      "https://youtube.com/playlist?list=PL123"
    );
    expect(synced.sourceUrl).toBe("https://youtube.com/playlist?list=PL123");

    const localCopy = db.duplicatePlaylistAsLocal("dup-user", synced.id);
    expect(localCopy).not.toBeNull();
    expect(localCopy!.id).not.toBe(synced.id);
    expect(localCopy!.name).toBe("My Synced Mix (Local Copy)");
    expect(localCopy!.sourceUrl).toBeNull();
    expect(localCopy!.lastSyncedAt).toBeNull();
    expect(localCopy!.tracks.map((t) => t.identifier)).toEqual(["snap-id-1", "snap-id-2"]);
  });

  test("persists OAuth refresh tokens on sessions and ownerOnlyInvites across app_config updates", () => {
    const futureExp = Date.now() + 3_600_000;
    const session = db.createSession(
      { id: "u-refresh", username: "refresher", globalName: "Refresher", avatarUrl: null },
      "access-1",
      60_000,
      { refreshToken: "refresh-1", tokenExpiresAt: futureExp }
    );
    const loaded = db.getSession(session.id);
    expect(loaded).not.toBeNull();
    expect(loaded!.accessToken).toBe("access-1");
    expect(loaded!.refreshToken).toBe("refresh-1");
    expect(loaded!.tokenExpiresAt).toBe(futureExp);

    const nextExp = Date.now() + 7_200_000;
    db.updateSessionTokens(session.id, "access-2", "refresh-2", nextExp);
    const refreshed = db.getSession(session.id);
    expect(refreshed!.accessToken).toBe("access-2");
    expect(refreshed!.refreshToken).toBe("refresh-2");
    expect(refreshed!.tokenExpiresAt).toBe(nextExp);

    expect(db.getOwnerOnlyInvites()).toBe(false);
    db.updateOwnerOnlyInvites(true);
    expect(db.getOwnerOnlyInvites()).toBe(true);

    // Preserved across other system config updates
    db.updateSystemTimezone("UTC");
    expect(db.getOwnerOnlyInvites()).toBe(true);
    db.updateOwnerOnlyInvites(false);
    expect(db.getOwnerOnlyInvites()).toBe(false);
  });

  test("preserves explicit UTC guild timezone even when systemTimezone is non-UTC and deduplicates monthly Wrapped DMs", () => {
    db.updateSystemTimezone("Asia/Tokyo");

    // New guild without explicit timezone inherits systemTimezone
    expect(db.getGuildSettings("guild-tz-inherit").timezone).toBe("Asia/Tokyo");

    // Guild explicitly set to UTC keeps UTC across cache clears
    const utcSaved = db.updateGuildSettings("guild-tz-utc", { timezone: "UTC" });
    expect(utcSaved.timezone).toBe("UTC");
    db.updateSystemTimezone("America/New_York"); // also clears guildSettingsCache
    expect(db.getGuildSettings("guild-tz-utc").timezone).toBe("UTC");
    expect(db.getGuildSettings("guild-tz-inherit").timezone).toBe("America/New_York");

    // Monthly Wrapped DM opt-in deduplication
    db.updateUserPreferences("dm-user-1", { monthlyWrappedDm: true });
    expect(db.getPendingMonthlyWrappedDmUsers("2026-11")).toContain("dm-user-1");
    db.markUserWrappedDmSent("dm-user-1", "2026-11");
    expect(db.getPendingMonthlyWrappedDmUsers("2026-11")).not.toContain("dm-user-1");
    expect(db.getPendingMonthlyWrappedDmUsers("2026-12")).toContain("dm-user-1");
  });

  test("persists, clamps, deduplicates, and resets v0.4.0 guild_settings columns", () => {
    const guildId = "guild-v040";
    const defaults = db.getGuildSettings(guildId);
    expect(defaults.voiceChannelStatusEnabled).toBe(true);
    expect(defaults.voiceChannelStatusTemplate).toBe("🎵 {title} - {artist}");
    expect(defaults.announceNowPlaying).toBe(true);
    expect(defaults.allowedTextChannelIds).toEqual([]);
    expect(defaults.allowedVoiceChannelIds).toEqual([]);
    expect(defaults.sponsorBlockEnabled).toBe(false);
    expect(defaults.sponsorBlockSegments).toEqual([
      "sponsor",
      "selfpromo",
      "interaction",
      "music_offtopic",
    ]);
    expect(defaults.ttsAnnouncements).toBe(false);

    const manyIds = Array.from({ length: 30 }, (_, i) => `chan-${i}`);
    const updated = db.updateGuildSettings(guildId, {
      voiceChannelStatusEnabled: false,
      voiceChannelStatusTemplate: `  ${"x".repeat(250)}  `,
      announceNowPlaying: false,
      allowedTextChannelIds: ["tc-1", "tc-1", "  ", ...manyIds],
      allowedVoiceChannelIds: ["vc-2", "vc-2", ...manyIds],
      sponsorBlockEnabled: true,
      sponsorBlockSegments: [
        "sponsor",
        "sponsor",
        "intro",
        "invalid_segment" as never,
        "outro",
      ],
      ttsAnnouncements: true,
    });

    expect(updated.voiceChannelStatusEnabled).toBe(false);
    expect(updated.voiceChannelStatusTemplate.length).toBe(200);
    expect(updated.announceNowPlaying).toBe(false);
    expect(updated.allowedTextChannelIds.length).toBe(25);
    expect(updated.allowedTextChannelIds[0]).toBe("tc-1");
    expect(new Set(updated.allowedTextChannelIds).size).toBe(25);
    expect(updated.allowedVoiceChannelIds.length).toBe(25);
    expect(updated.allowedVoiceChannelIds[0]).toBe("vc-2");
    expect(new Set(updated.allowedVoiceChannelIds).size).toBe(25);
    expect(updated.sponsorBlockEnabled).toBe(true);
    expect(updated.sponsorBlockSegments).toEqual(["sponsor", "intro", "outro"]);
    expect(updated.ttsAnnouncements).toBe(true);

    // Reload from SQLite after clearing cache via reset/new read
    (db as unknown as { guildSettingsCache: Map<string, unknown> }).guildSettingsCache.clear();
    const reloaded = db.getGuildSettings(guildId);
    expect(reloaded.voiceChannelStatusEnabled).toBe(false);
    expect(reloaded.voiceChannelStatusTemplate.length).toBe(200);
    expect(reloaded.announceNowPlaying).toBe(false);
    expect(reloaded.allowedTextChannelIds.length).toBe(25);
    expect(reloaded.allowedVoiceChannelIds.length).toBe(25);
    expect(reloaded.sponsorBlockEnabled).toBe(true);
    expect(reloaded.sponsorBlockSegments).toEqual(["sponsor", "intro", "outro"]);
    expect(reloaded.ttsAnnouncements).toBe(true);

    // Blank template falls back to default
    const blankTemplate = db.updateGuildSettings(guildId, { voiceChannelStatusTemplate: "   " });
    expect(blankTemplate.voiceChannelStatusTemplate).toBe("🎵 {title} - {artist}");

    // Reset restores all 8 columns to defaults
    const reset = db.resetGuildSettings(guildId);
    expect(reset.voiceChannelStatusEnabled).toBe(true);
    expect(reset.voiceChannelStatusTemplate).toBe("🎵 {title} - {artist}");
    expect(reset.announceNowPlaying).toBe(true);
    expect(reset.allowedTextChannelIds).toEqual([]);
    expect(reset.allowedVoiceChannelIds).toEqual([]);
    expect(reset.sponsorBlockEnabled).toBe(false);
    expect(reset.sponsorBlockSegments).toEqual([
      "sponsor",
      "selfpromo",
      "interaction",
      "music_offtopic",
    ]);
    expect(reset.ttsAnnouncements).toBe(false);
  });

  test("computes getWhoKnowsArtist with splitArtists collaboration matching and getServerLeaderboard periods", () => {
    const guildId = "guild-wk-lb";
    db.updateGuildSettings(guildId, { timezone: "UTC" });

    const collabTrack = {
      encoded: "",
      identifier: "wk-1",
      title: "Starlight Collab",
      author: "Nova feat. Echo",
      duration: 200_000,
      uri: null,
      artworkUrl: null,
      sourceName: "youtube",
      isStream: false,
    };
    const commaCollab = {
      encoded: "",
      identifier: "wk-2",
      title: "Pulse",
      author: "Echo, Drift",
      duration: 180_000,
      uri: null,
      artworkUrl: null,
      sourceName: "youtube",
      isStream: false,
    };
    const soloOther = {
      encoded: "",
      identifier: "wk-3",
      title: "Horizon",
      author: "Soloist",
      duration: 210_000,
      uri: null,
      artworkUrl: null,
      sourceName: "youtube",
      isStream: false,
    };

    db.recordPlayHistory("wk-alice", collabTrack, null, 0, { guildId, username: "Alice" });
    db.recordPlayHistory("wk-alice", commaCollab, null, 0, { guildId, username: "Alice" });
    db.recordPlayHistory("wk-alice", commaCollab, null, 0, { guildId, username: "Alice" });
    db.recordPlayHistory("wk-alice", commaCollab, null, 0, { guildId, username: "Alice" });
    db.recordPlayHistory("wk-bob", collabTrack, null, 0, { guildId, username: "Bob" });
    db.recordPlayHistory("wk-carol", soloOther, null, 0, { guildId, username: "Carol" });

    const whoEcho = db.getWhoKnowsArtist(guildId, "echo");
    expect(whoEcho.artist).toBe("Echo");
    expect(whoEcho.totalPlays).toBe(5);
    expect(whoEcho.crownUserId).toBe("wk-alice");
    expect(whoEcho.topTrackTitle).toBe("Pulse");
    expect(whoEcho.entries.map((e) => [e.userId, e.plays])).toEqual([
      ["wk-alice", 4],
      ["wk-bob", 1],
    ]);

    const emptyWk = db.getWhoKnowsArtist(guildId, "Unknown Artist");
    expect(emptyWk.totalPlays).toBe(0);
    expect(emptyWk.crownUserId).toBeNull();
    expect(emptyWk.entries).toEqual([]);

    // Insert historical plays across year and older-than-year boundaries
    const sqlite = (db as unknown as { db: { query: (sql: string) => { run: (...args: unknown[]) => void } } }).db;
    const now = new Date();
    const prevMonthSameYear =
      now.getUTCMonth() > 0
        ? Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)
        : null;
    const twoYearsAgo = Date.UTC(now.getUTCFullYear() - 2, 5, 15);
    if (prevMonthSameYear !== null) {
      sqlite
        .query(
          `INSERT INTO play_history (user_id, track_json, played_at, playlist_name, guild_id, requester_name, requester_avatar)
           VALUES (?, ?, ?, NULL, ?, ?, NULL)`
        )
        .run("wk-dave", JSON.stringify(soloOther), prevMonthSameYear, guildId, "Dave");
    }
    sqlite
      .query(
        `INSERT INTO play_history (user_id, track_json, played_at, playlist_name, guild_id, requester_name, requester_avatar)
         VALUES (?, ?, ?, NULL, ?, ?, NULL)`
      )
      .run("wk-eve", JSON.stringify(soloOther), twoYearsAgo, guildId, "Eve");

    const monthLb = db.getServerLeaderboard(guildId, "month");
    const yearLb = db.getServerLeaderboard(guildId, "year");
    const allLb = db.getServerLeaderboard(guildId, "all");

    expect(monthLb.period).toBe("month");
    expect(monthLb.totalPlays).toBe(6);
    expect(monthLb.topListeners[0].userId).toBe("wk-alice");
    expect(monthLb.topListeners[0].plays).toBe(4);

    expect(yearLb.period).toBe("year");
    expect(yearLb.totalPlays).toBe(prevMonthSameYear !== null ? 7 : 6);

    expect(allLb.period).toBe("all");
    expect(allLb.totalPlays).toBe(prevMonthSameYear !== null ? 8 : 7);
    expect(allLb.topListeners.some((l) => l.userId === "wk-eve")).toBe(true);
    expect(monthLb.topListeners.some((l) => l.userId === "wk-eve")).toBe(false);
  });

  test("exportFullBackup respects includeHistory and includeCredentials flags", () => {
    const backupTempDir = mkdtempSync(join(tmpdir(), "cadence-export-test-"));
    const exportDb = new CadenceDatabase(backupTempDir);
    try {
      exportDb.saveAppConfig({
        discordToken: "secret-bot-token",
        discordClientId: "123456789012345678",
        discordClientSecret: "secret-oauth-client",
        dashboardUrl: "https://cadence.example.com",
        botPrefix: "!",
        defaultSearchSource: "ytmsearch",
        systemTimezone: "UTC",
        ownerOnlyInvites: true,
        ownerUserId: "owner-123",
        setupCompleted: true,
      });
      exportDb.updateGuildSettings("exp-g1", {
        prefix: "!",
        defaultVolume: 72,
        djRoleId: "role-dj-1",
      });
      exportDb.createPlaylist("exp-u1", "Favorites");
      exportDb.updateUserPreferences("exp-u1", {
        locale: "de",
        monthlyWrappedDm: true,
      });
      exportDb.recordPlayHistory("exp-u1", {
        encoded: "enc-exp",
        identifier: "exp-track-1",
        title: "Export Song",
        author: "Export Artist",
        duration: 180_000,
        uri: null,
        artworkUrl: null,
        sourceName: "youtube",
        isStream: false,
      });

      const defaultBundle = exportDb.exportFullBackup({ appVersion: "0.4.3" });
      expect(defaultBundle.format).toBe("cadence-backup");
      expect(defaultBundle.schemaVersion).toBe(1);
      expect(defaultBundle.appVersion).toBe("0.4.3");
      expect(defaultBundle.includesCredentials).toBe(false);
      expect(defaultBundle.includesHistory).toBe(true);
      expect(defaultBundle.data.appConfig?.discordToken).toBeUndefined();
      expect(defaultBundle.data.appConfig?.discordClientId).toBeUndefined();
      expect(defaultBundle.data.appConfig?.discordClientSecret).toBeUndefined();
      expect(defaultBundle.data.appConfig?.dashboardUrl).toBe("https://cadence.example.com");
      expect(defaultBundle.data.playHistory?.length).toBe(1);
      expect(defaultBundle.data.guildSettings?.some((g) => g.guildId === "exp-g1")).toBe(true);

      const noHistoryBundle = exportDb.exportFullBackup({
        appVersion: "0.4.3",
        includeHistory: false,
      });
      expect(noHistoryBundle.includesHistory).toBe(false);
      expect(noHistoryBundle.data.playHistory).toBeUndefined();

      const withCredsBundle = exportDb.exportFullBackup({
        appVersion: "0.4.3",
        includeCredentials: true,
      });
      expect(withCredsBundle.includesCredentials).toBe(true);
      expect(withCredsBundle.data.appConfig?.discordToken).toBe("secret-bot-token");
      expect(withCredsBundle.data.appConfig?.discordClientId).toBe("123456789012345678");
      expect(withCredsBundle.data.appConfig?.discordClientSecret).toBe("secret-oauth-client");
    } finally {
      exportDb.close();
      rmSync(backupTempDir, { recursive: true, force: true });
    }
  });

  test("importFullBackup merge mode preserves rows, deduplicates history, clamps invalid numbers, and guards credentials", () => {
    const mergeDir = mkdtempSync(join(tmpdir(), "cadence-merge-test-"));
    const mergeDb = new CadenceDatabase(mergeDir);
    try {
      mergeDb.saveAppConfig({
        discordToken: "existing-token",
        discordClientId: "111111111111111111",
        discordClientSecret: "existing-secret",
        dashboardUrl: "https://existing.example.com",
        botPrefix: "?",
        defaultSearchSource: "ytmsearch",
        setupCompleted: true,
      });
      mergeDb.updateGuildSettings("existing-guild", { defaultVolume: 65, prefix: "$" });
      const histTrack = {
        encoded: "",
        identifier: "dup-track",
        title: "Dup Song",
        author: "Dup Artist",
        duration: 150_000,
        uri: null,
        artworkUrl: null,
        sourceName: "youtube",
        isStream: false,
      };
      mergeDb.recordPlayHistory("hist-user", histTrack);
      const existingHist = mergeDb.getPlayHistory("hist-user", 10, 0)[0];

      const bundle = {
        format: "cadence-backup" as const,
        schemaVersion: 1 as const,
        exportedAt: new Date().toISOString(),
        appVersion: "0.4.3",
        includesCredentials: true,
        includesHistory: true,
        data: {
          appConfig: {
            dashboardUrl: "https://incoming.example.com",
            botPrefix: "!",
            defaultSearchSource: "ytsearch" as const,
            trackStuckTimeoutMs: 999_999,
            discordToken: "",
            discordClientId: "222222222222222222",
            discordClientSecret: "   ",
            setupCompleted: true,
          },
          guildSettings: [
            {
              guildId: "imported-guild",
              prefix: "!",
              defaultVolume: 250,
              djRoleId: null,
              accessRoleIds: [],
              adminRoleIds: [],
              stay247: false,
              autoplay: true,
              allowDuplicates: true,
              pauseOnEmpty: true,
              pauseOnEmptySeconds: 999,
              emptyVcDisconnectMinutes: -5,
              ignoreDeafenedListeners: false,
              defaultPlayNext: false,
              relatedPlayNext: false,
              maxHistory: 50_000,
              liveLyricsInChat: false,
              liveLyricsRepostNewest: true,
              ytmHideMusicVideos: false,
              voteSkipEnabled: false,
              voteSkipPercent: 5,
              maxTracksPerUser: 999,
              fairQueue: false,
              maxTrackDurationMinutes: 999,
              blacklistedTerms: [],
              requestChannelId: null,
              timezone: "UTC",
              monthlyWrappedEnabled: false,
              monthlyWrappedChannelId: null,
              voiceChannelStatusEnabled: true,
              voiceChannelStatusTemplate: "🎵 {title} - {artist}",
              announceNowPlaying: true,
              allowedTextChannelIds: [],
              allowedVoiceChannelIds: [],
              sponsorBlockEnabled: false,
              sponsorBlockSegments: ["sponsor" as const],
              ttsAnnouncements: false,
            },
          ],
          playHistory: [
            {
              userId: "hist-user",
              track: histTrack,
              playedAt: existingHist.playedAt,
              playlistName: null,
              guildId: null,
              requesterName: null,
              requesterAvatar: null,
            },
            {
              userId: "hist-user",
              track: { ...histTrack, identifier: "new-track", title: "New Song" },
              playedAt: existingHist.playedAt + 5000,
              playlistName: null,
              guildId: null,
              requesterName: null,
              requesterAvatar: null,
            },
          ],
        },
      };

      // First merge with includeCredentials: false
      const resNoCreds = mergeDb.importFullBackup(bundle, {
        mode: "merge",
        includeCredentials: false,
        includeHistory: true,
      });
      expect(resNoCreds.mode).toBe("merge");
      expect(resNoCreds.imported.playHistory).toBe(1); // deduplicated existing track
      expect(resNoCreds.imported.hasCredentials).toBe(false);
      expect(mergeDb.getAppConfig()?.discordToken).toBe("existing-token");
      expect(mergeDb.getAppConfig()?.discordClientId).toBe("111111111111111111");
      expect(mergeDb.getAppConfig()?.discordClientSecret).toBe("existing-secret");
      expect(mergeDb.getAppConfig()?.trackStuckTimeoutMs).toBe(60_000);
      expect(mergeDb.getGuildSettings("existing-guild").defaultVolume).toBe(65);
      const impGuild = mergeDb.getGuildSettings("imported-guild");
      expect(impGuild.defaultVolume).toBe(100);
      expect(impGuild.pauseOnEmptySeconds).toBe(300);
      expect(impGuild.emptyVcDisconnectMinutes).toBe(0);
      expect(impGuild.maxHistory).toBe(10_000);
      expect(impGuild.voteSkipPercent).toBe(10);
      expect(impGuild.maxTracksPerUser).toBe(100);
      expect(impGuild.maxTrackDurationMinutes).toBe(360);
      expect(mergeDb.getPlayHistoryCount("hist-user")).toBe(2);

      // Merge again with includeCredentials: true -> ignores blank token/secret, updates non-empty clientId
      const resWithCreds = mergeDb.importFullBackup(bundle, {
        mode: "merge",
        includeCredentials: true,
        includeHistory: true,
      });
      expect(resWithCreds.imported.hasCredentials).toBe(true);
      expect(resWithCreds.imported.playHistory).toBe(0);
      expect(mergeDb.getAppConfig()?.discordToken).toBe("existing-token");
      expect(mergeDb.getAppConfig()?.discordClientSecret).toBe("existing-secret");
      expect(mergeDb.getAppConfig()?.discordClientId).toBe("222222222222222222");
    } finally {
      mergeDb.close();
      rmSync(mergeDir, { recursive: true, force: true });
    }
  });

  test("importFullBackup replace mode clears backed-up tables while preserving sessions and supports skipSetupCompleted", () => {
    const repDir = mkdtempSync(join(tmpdir(), "cadence-replace-test-"));
    const repDb = new CadenceDatabase(repDir);
    try {
      const session = repDb.createSession(
        { id: "keep-u", username: "keep", globalName: "Keep Me", avatarUrl: null },
        "access-keep"
      );
      repDb.updateGuildSettings("old-guild", { prefix: "!" });
      repDb.createPlaylist("old-u", "Old Playlist");
      repDb.createGuildPlaylist(
        "old-guild",
        "Old Community",
        { id: "old-u", username: "Old", avatarUrl: null },
        []
      );
      repDb.togglePinTrack("old-u", {
        encoded: "",
        identifier: "old-pin",
        title: "Old Pin",
        author: "Artist",
        duration: 120_000,
        uri: null,
        artworkUrl: null,
        sourceName: "youtube",
        isStream: false,
      });
      repDb.updateUserPreferences("old-u", { locale: "fr" });
      repDb.recordPlayHistory("old-u", {
        encoded: "",
        identifier: "old-hist",
        title: "Old Hist",
        author: "Artist",
        duration: 120_000,
        uri: null,
        artworkUrl: null,
        sourceName: "youtube",
        isStream: false,
      });

      const bundle = {
        format: "cadence-backup" as const,
        schemaVersion: 1 as const,
        exportedAt: new Date().toISOString(),
        appVersion: "0.4.3",
        includesCredentials: true,
        includesHistory: true,
        data: {
          appConfig: {
            dashboardUrl: "https://restored.example.com",
            botPrefix: ">>",
            defaultSearchSource: "scsearch" as const,
            discordToken: "restored-token",
            discordClientId: "333333333333333333",
            discordClientSecret: "restored-secret",
            setupCompleted: true,
          },
          guildSettings: [
            {
              guildId: "new-guild",
              prefix: ">>",
              defaultVolume: 80,
              djRoleId: null,
              accessRoleIds: [],
              adminRoleIds: [],
              stay247: true,
              autoplay: false,
              allowDuplicates: true,
              pauseOnEmpty: true,
              pauseOnEmptySeconds: 10,
              emptyVcDisconnectMinutes: 30,
              ignoreDeafenedListeners: false,
              defaultPlayNext: false,
              relatedPlayNext: false,
              maxHistory: 500,
              liveLyricsInChat: false,
              liveLyricsRepostNewest: true,
              ytmHideMusicVideos: false,
              voteSkipEnabled: false,
              voteSkipPercent: 50,
              maxTracksPerUser: 0,
              fairQueue: false,
              maxTrackDurationMinutes: 0,
              blacklistedTerms: [],
              requestChannelId: null,
              timezone: "UTC",
              monthlyWrappedEnabled: false,
              monthlyWrappedChannelId: null,
              voiceChannelStatusEnabled: true,
              voiceChannelStatusTemplate: "🎵 {title} - {artist}",
              announceNowPlaying: true,
              allowedTextChannelIds: [],
              allowedVoiceChannelIds: [],
              sponsorBlockEnabled: false,
              sponsorBlockSegments: ["sponsor" as const],
              ttsAnnouncements: false,
            },
          ],
          playlists: [],
          guildPlaylists: [],
          pinnedTracks: [],
          userPreferences: [],
          playHistory: [],
        },
      };

      const resNoCreds = repDb.importFullBackup(bundle, {
        mode: "replace",
        includeCredentials: false,
        includeHistory: true,
        skipSetupCompleted: true,
      });

      // Session MUST survive replace mode
      expect(repDb.getSession(session.id)?.accessToken).toBe("access-keep");
      // Backed-up tables were cleared and replaced
      expect(repDb.getGuildSettings("old-guild").prefix).not.toBe("!");
      expect(repDb.getGuildSettings("new-guild").prefix).toBe(">>");
      expect(repDb.getUserPlaylists("old-u").filter((p) => !p.isLiked)).toHaveLength(0);
      expect(repDb.getGuildPlaylists("old-guild")).toHaveLength(0);
      expect(repDb.getPinnedTracks("old-u")).toHaveLength(0);
      expect(repDb.getUserPreferences("old-u").locale).toBe("auto");
      expect(repDb.getPlayHistoryCount("old-u")).toBe(0);
      // setup_completed stayed false and prefill excluded credentials
      expect(repDb.getAppConfig()?.setupCompleted).toBe(false);
      expect(resNoCreds.prefill?.dashboardUrl).toBe("https://restored.example.com");
      expect(resNoCreds.prefill?.botPrefix).toBe(">>");
      expect(resNoCreds.prefill?.defaultSearchSource).toBe("scsearch");
      expect(resNoCreds.prefill?.botToken).toBeUndefined();
      expect(resNoCreds.prefill?.clientId).toBeUndefined();
      expect(resNoCreds.prefill?.clientSecret).toBeUndefined();

      // Now import with skipSetupCompleted: true and includeCredentials: true
      const resCreds = repDb.importFullBackup(bundle, {
        mode: "merge",
        includeCredentials: true,
        includeHistory: false,
        skipSetupCompleted: true,
      });
      expect(repDb.getAppConfig()?.setupCompleted).toBe(false);
      expect(resCreds.prefill?.botToken).toBe("restored-token");
      expect(resCreds.prefill?.clientId).toBe("333333333333333333");
      expect(resCreds.prefill?.clientSecret).toBe("restored-secret");
    } finally {
      repDb.close();
      rmSync(repDir, { recursive: true, force: true });
    }
  });

  test("shared/backup helpers validate bundles, strip guild IDs when requested, and block prototype pollution", () => {
    const validRaw = JSON.parse(
      JSON.stringify({
        format: "cadence-backup",
        schemaVersion: 1,
        appVersion: "0.4.3",
        exportedAt: "2026-12-20T00:00:00Z",
        includesCredentials: true,
        includesHistory: false,
        data: {
          guildSettings: [{ guildId: "g1" }],
          playlists: [{ id: "p1" }],
          appConfig: {
            dashboardUrl: "https://cadence.example.com",
            discordToken: "tok",
          },
        },
      }).replace(
        '"discordToken":"tok"',
        '"discordToken":"tok","__proto__":{"polluted":true}'
      )
    );
    const okBundle = validateBackupBundle(validRaw);
    expect(okBundle.ok).toBe(true);
    if (okBundle.ok) {
      const summary = summarizeBackupBundle(okBundle.bundle);
      expect(summary.guildSettings).toBe(1);
      expect(summary.playlists).toBe(1);
      expect(summary.hasAppConfig).toBe(true);
      expect(summary.hasCredentials).toBe(true);
      expect(summary.playHistory).toBe(0);
    }

    expect(validateBackupBundle(null).ok).toBe(false);
    expect(validateBackupBundle({ format: "wrong", schemaVersion: 1, data: {} }).ok).toBe(false);
    expect(validateBackupBundle({ format: "cadence-backup", schemaVersion: 99, data: {} }).ok).toBe(false);
    expect(validateBackupBundle({ format: "cadence-backup", schemaVersion: 1, data: [] }).ok).toBe(false);

    // Personal settings export & validation
    const personal = buildPersonalSettingsExport(
      { locale: "ja", playlistSort: "recent", monthlyWrappedDm: true },
      "0.4.3"
    );
    expect(personal.format).toBe("cadence-settings");
    expect(personal.scope).toBe("personal");
    expect(validateSettingsExport(personal, "personal").ok).toBe(true);
    expect(validateSettingsExport(personal, "server").ok).toBe(false);

    // Server settings export strips guild-specific IDs when includeGuildIds is false
    const serverPortable = buildServerSettingsExport(
      {
        guildId: "12345",
        prefix: "!",
        defaultVolume: 80,
        djRoleId: "role-dj",
        accessRoleIds: ["role-a"],
        adminRoleIds: ["role-adm"],
        requestChannelId: "chan-req",
        monthlyWrappedChannelId: "chan-wrap",
        allowedTextChannelIds: ["tc-1"],
        allowedVoiceChannelIds: ["vc-1"],
        roles: [{ id: "r1", name: "Role", color: "#fff" }],
        textChannels: [{ id: "tc-1", name: "general" }],
        voiceChannels: [{ id: "vc-1", name: "Music" }],
      },
      "My Guild",
      false,
      "0.4.3"
    );
    expect(serverPortable.guildSettings?.prefix).toBe("!");
    expect(serverPortable.guildSettings?.djRoleId).toBeUndefined();
    expect(serverPortable.guildSettings?.accessRoleIds).toBeUndefined();
    expect(serverPortable.guildSettings?.adminRoleIds).toBeUndefined();
    expect(serverPortable.guildSettings?.requestChannelId).toBeUndefined();
    expect(serverPortable.guildSettings?.monthlyWrappedChannelId).toBeUndefined();
    expect(serverPortable.guildSettings?.allowedTextChannelIds).toBeUndefined();
    expect(serverPortable.guildSettings?.allowedVoiceChannelIds).toBeUndefined();
    expect((serverPortable.guildSettings as Record<string, unknown>)?.guildId).toBeUndefined();
    expect((serverPortable.guildSettings as Record<string, unknown>)?.roles).toBeUndefined();
    expect((serverPortable.guildSettings as Record<string, unknown>)?.voiceChannels).toBeUndefined();

    const serverWithIds = buildServerSettingsExport(
      { prefix: "!", djRoleId: "role-dj", allowedVoiceChannelIds: ["vc-1"] },
      "My Guild",
      true,
      "0.4.3"
    );
    expect(serverWithIds.guildSettings?.djRoleId).toBe("role-dj");
    expect(serverWithIds.guildSettings?.allowedVoiceChannelIds).toEqual(["vc-1"]);

    // Prototype pollution & wrong format rejection
    const pollutedJson = JSON.parse(
      '{"format":"cadence-settings","schemaVersion":1,"scope":"personal","preferences":{"locale":"es","__proto__":{"isAdmin":true},"constructor":{"bad":1},"unknownKey":"x"}}'
    );
    const validatedPolluted = validateSettingsExport(pollutedJson, "personal");
    expect(validatedPolluted.ok).toBe(true);
    if (validatedPolluted.ok) {
      expect(validatedPolluted.data.preferences?.locale).toBe("es");
      expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
      expect("unknownKey" in (validatedPolluted.data.preferences ?? {})).toBe(false);
    }
    expect(validateSettingsExport({ format: "nope", schemaVersion: 1, scope: "personal" }, "personal").ok).toBe(false);
    expect(validateSettingsExport({ format: "cadence-settings", schemaVersion: 2, scope: "personal", preferences: {} }, "personal").ok).toBe(false);
  });
});
