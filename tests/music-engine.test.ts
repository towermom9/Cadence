import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "discord.js";
import type { Player, Track } from "lavalink-client";
import type { TrackDTO } from "../shared/types";

const tempDir = mkdtempSync(join(tmpdir(), "cadence-music-engine-test-"));
process.env.DATA_DIR = tempDir;

const { CadenceDatabase } = await import("../server/db");
const { MusicService } = await import("../server/music");

function makeDto(id: string, opts?: Partial<TrackDTO>): TrackDTO {
  return {
    encoded: `enc-${id}`,
    identifier: id,
    title: `Song ${id}`,
    author: `Artist ${id}`,
    duration: 180_000,
    uri: `https://www.youtube.com/watch?v=${id}`,
    artworkUrl: null,
    sourceName: "youtubemusic",
    isStream: false,
    ...opts,
  };
}

function makeLavalinkTrack(
  id: string,
  opts?: {
    title?: string;
    author?: string;
    duration?: number;
    sourceName?: string;
    isAutoplay?: boolean;
    requesterId?: string;
  }
): Track {
  return {
    encoded: `enc-${id}`,
    info: {
      identifier: id,
      title: opts?.title ?? `Song ${id}`,
      author: opts?.author ?? `Artist ${id}`,
      duration: opts?.duration ?? 180_000,
      artworkUrl: null,
      uri: `https://www.youtube.com/watch?v=${id}`,
      sourceName: (opts?.sourceName ?? "youtubemusic") as Track["info"]["sourceName"],
      isSeekable: true,
      isStream: false,
      isrc: null,
    },
    pluginInfo: {},
    requester: opts?.requesterId
      ? { id: opts.requesterId, username: `User ${opts.requesterId}`, avatarUrl: null }
      : { id: "u-1", username: "User 1", avatarUrl: null },
    userData: opts?.isAutoplay ? { isAutoplay: 1 } : {},
  } as unknown as Track;
}

interface MockVcMember {
  id: string;
  displayName: string;
  user: {
    bot: boolean;
    globalName: string;
    username: string;
    displayAvatarURL: () => string;
  };
  voice: {
    deaf: boolean;
    selfDeaf: boolean;
    serverDeaf: boolean;
  };
}

function makeMockClient(membersMap: Map<string, MockVcMember[]>): Client {
  return {
    user: {
      id: "bot-1",
      username: "Cadence",
      globalName: "Cadence",
      displayAvatarURL: () => "https://example.com/bot.png",
    },
    guilds: {
      cache: {
        get: (guildId: string) => {
          const list = membersMap.get(guildId) ?? [];
          return {
            id: guildId,
            name: `Guild ${guildId}`,
            ownerId: "guild-owner",
            members: {
              cache: { get: () => undefined },
              me: { voice: { channelId: "vc-1" } },
            },
            channels: {
              cache: {
                get: () => ({
                  id: "vc-1",
                  name: "Voice",
                  isVoiceBased: () => true,
                  members: {
                    values: () => list.values(),
                    filter: (pred: (m: MockVcMember) => boolean) => {
                      const filtered = list.filter(pred);
                      return {
                        size: filtered.length,
                        has: (id: string) => filtered.some((m) => m.id === id),
                        map: <R>(fn: (m: MockVcMember) => R) => filtered.map(fn),
                      };
                    },
                  },
                }),
              },
            },
            shard: { send: () => {} },
          };
        },
      },
    },
  } as unknown as Client;
}

function makeMockPlayer(guildId: string) {
  const tracks: Track[] = [];
  const previous: Track[] = [];
  const playCalls: unknown[] = [];
  const state = {
    pauseCalls: 0,
    resumeCalls: 0,
    destroyCalls: 0,
    repeatMode: "off" as "off" | "track" | "queue",
  };

  const player = {
    guildId,
    voiceChannelId: "vc-1",
    textChannelId: "tc-1",
    connected: true,
    playing: true,
    paused: false,
    position: 0,
    node: { connected: true },
    get repeatMode() {
      return state.repeatMode;
    },
    set repeatMode(val: "off" | "track" | "queue") {
      state.repeatMode = val;
    },
    queue: {
      current: null as Track | null,
      tracks,
      previous,
      add: async (item: Track | Track[], index?: number) => {
        const list = Array.isArray(item) ? item : [item];
        if (typeof index === "number" && index >= 0 && index < tracks.length) {
          tracks.splice(index, 0, ...list);
        } else {
          tracks.push(...list);
        }
        return tracks.length;
      },
      splice: async (index: number, amount: number) => tracks.splice(index, amount),
      utils: { save: async () => {} },
    },
    play: async (opts?: { clientTrack?: Track; position?: number; paused?: boolean }) => {
      playCalls.push(opts);
      if (opts?.clientTrack) {
        player.queue.current = opts.clientTrack;
      } else if (!player.queue.current && tracks.length > 0) {
        player.queue.current = tracks.shift() ?? null;
      }
      player.playing = Boolean(player.queue.current);
      player.paused = Boolean(opts?.paused);
      return player;
    },
    pause: async () => {
      state.pauseCalls += 1;
      player.paused = true;
      return player;
    },
    resume: async () => {
      state.resumeCalls += 1;
      player.paused = false;
      return player;
    },
    setRepeatMode: async (mode: "off" | "track" | "queue") => {
      state.repeatMode = mode;
      return player;
    },
    stopPlaying: async () => {
      player.playing = false;
      player.paused = false;
      return player;
    },
    destroy: async () => {
      state.destroyCalls += 1;
      player.connected = false;
      player.playing = false;
    },
  };

  return {
    player: player as unknown as Player,
    playCalls,
    state,
  };
}

function makeMember(id: string, deafened = false): MockVcMember {
  return {
    id,
    displayName: `User ${id}`,
    user: {
      bot: false,
      globalName: `User ${id}`,
      username: `user_${id}`,
      displayAvatarURL: () => "https://example.com/u.png",
    },
    voice: {
      deaf: deafened,
      selfDeaf: deafened,
      serverDeaf: false,
    },
  };
}

describe("MusicService engine invariants", () => {
  let db: InstanceType<typeof CadenceDatabase>;
  const createdServices: InstanceType<typeof MusicService>[] = [];

  function createMusic(membersMap: Map<string, MockVcMember[]>) {
    const svc = new MusicService(makeMockClient(membersMap), db);
    createdServices.push(svc);
    return svc;
  }

  beforeAll(() => {
    db = new CadenceDatabase(tempDir);
  });

  afterAll(async () => {
    for (const svc of createdServices) {
      await svc.destroy();
    }
    createdServices.length = 0;
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  test("isPrivileged honors setBotOwnerChecker regardless of guild membership", () => {
    const membersMap = new Map<string, MockVcMember[]>();
    const music = createMusic(membersMap);

    expect(music.isPrivileged("g-owner-test", "owner-1")).toBe(false);
    music.setBotOwnerChecker((userId) => userId === "owner-1");
    expect(music.isPrivileged("g-owner-test", "owner-1")).toBe(true);
    expect(music.isPrivileged("g-owner-test", "random-user")).toBe(false);
  });

  test("shuffle only shuffles manual tracks and rejects queues with fewer than 2 manual tracks", async () => {
    const membersMap = new Map<string, MockVcMember[]>([["g-shuffle", [makeMember("u-1")]]]);
    const music = createMusic(membersMap);
    const { player } = makeMockPlayer("g-shuffle");
    (music.manager as unknown as { players: Map<string, Player> }).players.set("g-shuffle", player);

    const m1 = makeLavalinkTrack("m1");
    const a1 = makeLavalinkTrack("a1", { isAutoplay: true });
    const a2 = makeLavalinkTrack("a2", { isAutoplay: true });
    await player.queue.add([m1, a1, a2]);

    await expect(music.shuffle("g-shuffle")).rejects.toThrow("Need at least 2 queued tracks to shuffle.");

    const m2 = makeLavalinkTrack("m2");
    const m3 = makeLavalinkTrack("m3");
    await player.queue.splice(0, player.queue.tracks.length);
    await player.queue.add([m1, m2, m3, a1, a2]);

    const count = await music.shuffle("g-shuffle");
    expect(count).toBe(3);
    expect(player.queue.tracks.slice(3)).toEqual([a1, a2]);
    expect(player.queue.tracks.slice(0, 3).map((t) => t.info.identifier).sort()).toEqual([
      "m1",
      "m2",
      "m3",
    ]);
  });

  test("enqueue with allowDuplicates=false still enforces blacklist and maxTrackDurationMinutes", async () => {
    const guildId = "g-guardrails";
    db.updateGuildSettings(guildId, {
      allowDuplicates: false,
      blacklistedTerms: ["forbidden"],
      maxTrackDurationMinutes: 5,
      autoplay: false,
    });
    const music = createMusic(new Map());
    const { player } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);
    player.queue.current = makeLavalinkTrack("cur-1");

    const requester = { id: "u-1", username: "User 1", avatarUrl: null };
    const result = await music.enqueue(
      guildId,
      "vc-1",
      [
        makeDto("bad-1", { title: "Forbidden Remix" }),
        makeDto("long-1", { duration: 10 * 60_000 }),
        makeDto("cur-1", { title: "Already Playing" }),
        makeDto("ok-1", { title: "Valid Song" }),
      ],
      "end",
      requester
    );

    expect(result.added).toBe(1);
    expect(player.queue.tracks.map((t) => t.info.identifier)).toEqual(["ok-1"]);
  });

  test("handleAutoplay and populateAutoplayQueue enforce guardrails without falling back to unsafe candidates, and dismissQueue does not deadlock autoplayInFlight", async () => {
    const guildId = "g-autoplay-guard";
    db.updateGuildSettings(guildId, {
      autoplay: true,
      blacklistedTerms: ["banned"],
      maxTrackDurationMinutes: 5,
      ytmHideMusicVideos: true,
    });
    const music = createMusic(new Map());
    const { player } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);
    player.queue.current = makeLavalinkTrack("seed-1");

    // Mock getAutoplayCandidates with a deferred promise so we can test dismissQueue mid-flight
    let releaseFirst!: (tracks: Track[]) => void;
    let callCount = 0;
    (music as unknown as { getAutoplayCandidates: () => Promise<Track[]> }).getAutoplayCandidates =
      () => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise<Track[]>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return Promise.resolve([
          makeLavalinkTrack("unsafe-bl", { title: "Banned Song", isAutoplay: true }),
          makeLavalinkTrack("unsafe-dur", { duration: 600_000, isAutoplay: true }),
          makeLavalinkTrack("unsafe-mv", {
            title: "Track (Official Music Video)",
            isAutoplay: true,
          }),
        ]);
      };

    const firstPopulate = music.populateAutoplayQueue(guildId, false);
    await music.dismissQueue(guildId);
    releaseFirst([makeLavalinkTrack("stale-1", { isAutoplay: true })]);
    expect(await firstPopulate).toBe(0);

    // Ensure autoplayInFlight was NOT deadlocked by dismissQueue bumping generation
    player.queue.current = makeLavalinkTrack("seed-2");
    const added = await music.populateAutoplayQueue(guildId, false);
    expect(added).toBe(0);
    expect(player.queue.tracks.length).toBe(0);

    // Verify handleAutoplay (onEmptyQueue) also filters out all unsafe candidates
    await (
      music as unknown as { handleAutoplay: (p: Player, last: Track) => Promise<void> }
    ).handleAutoplay(player, makeLavalinkTrack("seed-2"));
    expect(player.queue.tracks.length).toBe(0);
  });

  test("trackStuck recovery on empty queue intercepts queueEnd and replays at position", async () => {
    const guildId = "g-stuck-empty";
    const membersMap = new Map<string, MockVcMember[]>([[guildId, [makeMember("u-1")]]]);
    const music = createMusic(membersMap);
    const { player, playCalls } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    const stalled = makeLavalinkTrack("stalled-empty");
    player.queue.current = stalled;
    player.position = 15_000;

    const origWarn = console.warn;
    console.warn = () => {};
    try {
      music.manager.emit("trackStuck", player, stalled, {
        type: "TrackStuckEvent",
        guildId,
        track: {} as never,
        thresholdMs: 20_000,
      });
      // Simulate lavalink-client stopping stream -> queueEnd after pushing stalled to previous
      player.queue.previous.unshift(stalled);
      player.queue.current = null;
      music.manager.emit("queueEnd", player, stalled, {
        type: "TrackEndEvent",
        guildId,
        track: {} as never,
        reason: "stopped",
      });

      await Promise.resolve();
      await Promise.resolve();
    } finally {
      console.warn = origWarn;
    }

    expect(playCalls.length).toBe(1);
    expect(playCalls[0]).toMatchObject({
      clientTrack: stalled,
      position: 15_000,
      paused: false,
      noReplace: false,
    });
    expect(player.queue.previous.length).toBe(0);
    expect(player.queue.current).toBe(stalled);
  });

  test("handleVoiceChannelEmpty does not override a manual pause when listeners rejoin", async () => {
    const guildId = "g-manual-pause";
    db.updateGuildSettings(guildId, { pauseOnEmpty: true, pauseOnEmptySeconds: 0 });
    const membersMap = new Map<string, MockVcMember[]>([[guildId, []]]);
    const music = createMusic(membersMap);
    const { player, state } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);
    player.queue.current = makeLavalinkTrack("t1");
    player.paused = true; // Manually paused before everyone left

    music.handleVoiceChannelEmpty(guildId, "vc-1");
    membersMap.set(guildId, [makeMember("u-1")]);
    music.handleVoiceChannelOccupied(guildId);

    await Promise.resolve();
    expect(state.resumeCalls).toBe(0);
    expect(player.paused).toBe(true);
  });

  test("castVoteSkip rejects deafened users when ignoreDeafenedListeners is enabled", async () => {
    const guildId = "g-voteskip-deaf";
    db.updateGuildSettings(guildId, { voteSkipEnabled: true, ignoreDeafenedListeners: true });
    const membersMap = new Map<string, MockVcMember[]>([
      [guildId, [makeMember("u-deaf", true), makeMember("u-active", false)]],
    ]);
    const music = createMusic(membersMap);
    const { player } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);
    player.queue.current = makeLavalinkTrack("t1");

    await expect(music.castVoteSkip(guildId, "u-deaf")).rejects.toThrow("Deafened listeners");
  });

  test("setRepeatMode off clears queueLoopWrapped so play_history resumes recording", async () => {
    const guildId = "g-loop-history";
    const membersMap = new Map<string, MockVcMember[]>([[guildId, [makeMember("u-1")]]]);
    const music = createMusic(membersMap);
    const { player } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    (music as unknown as { queueLoopWrapped: Set<string> }).queueLoopWrapped.add(guildId);
    await music.setRepeatMode(guildId, "off");

    const t1 = makeLavalinkTrack("hist-1", { requesterId: "u-hist-check" });
    music.manager.emit("trackStart", player, t1, { type: "TrackStartEvent", guildId, track: {} as never });

    const history = db.getPlayHistory("u-hist-check", 10);
    expect(history.length).toBe(1);
    expect(history[0].track.identifier).toBe("hist-1");
  });

  test("end_of_track sleep timer disconnects on queueEnd and pendingSleepPause preserves trackStart cleanup", async () => {
    const guildId = "g-sleep";
    const membersMap = new Map<string, MockVcMember[]>([[guildId, [makeMember("u-1")]]]);
    const music = createMusic(membersMap);
    const { player, state } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);
    player.queue.current = makeLavalinkTrack("s1");

    music.setSleepTimer(guildId, { mode: "end_of_track", action: "disconnect" });
    music.manager.emit("queueEnd", player, player.queue.current, {
      type: "TrackEndEvent",
      guildId,
      track: {} as never,
      reason: "finished",
    });
    expect(state.destroyCalls).toBe(1);
    expect(music.getSleepTimer(guildId)).toBeNull();

    // Test pendingSleepPause in trackStart still clears isAutoplay & voteSkips
    player.paused = false;
    (music as unknown as { pendingSleepPause: Set<string> }).pendingSleepPause.add(guildId);
    (music as unknown as { voteSkips: Map<string, Set<string>> }).voteSkips.set(
      guildId,
      new Set(["u-1"])
    );
    const autoTrack = makeLavalinkTrack("s2", { isAutoplay: true });
    player.queue.current = autoTrack;
    music.manager.emit("trackStart", player, autoTrack, {
      type: "TrackStartEvent",
      guildId,
      track: {} as never,
    });
    await Promise.resolve();

    expect(state.pauseCalls).toBe(1);
    expect((autoTrack.userData as { isAutoplay?: number }).isAutoplay).toBe(0);
    expect(music.getVoteSkipState(guildId).voters).toEqual([]);
  });

  test("trackStuck recovery restores displaced queue track, avoids duplicate history, and replays at position", async () => {
    const guildId = "g-stuck";
    const membersMap = new Map<string, MockVcMember[]>([[guildId, [makeMember("u-1")]]]);
    const music = createMusic(membersMap);
    const { player, playCalls } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    const stalled = makeLavalinkTrack("stalled-1", { requesterId: "u-stuck-user" });
    const nextTrack = makeLavalinkTrack("next-1");
    player.queue.current = stalled;
    player.position = 42_000;
    await player.queue.add(nextTrack);

    // Emit trackStuck and simulate lavalink-client's immediate queueTrackEnd mutation.
    // server/music.ts uses a 25ms delay when upcoming tracks exist; wait on player.play directly.
    let resolveRecovered!: () => void;
    const recovered = new Promise<void>((resolve) => {
      resolveRecovered = resolve;
    });
    const origPlay = player.play.bind(player);
    player.play = async (opts) => {
      const result = await origPlay(opts);
      resolveRecovered();
      return result;
    };

    const origWarn = console.warn;
    console.warn = () => {};
    try {
      music.manager.emit("trackStuck", player, stalled, {
        type: "TrackStuckEvent",
        guildId,
        track: {} as never,
        thresholdMs: 20_000,
      });
      player.queue.previous.unshift(stalled);
      player.queue.current = player.queue.tracks.shift() ?? null;

      await recovered;
    } finally {
      console.warn = origWarn;
      player.play = origPlay;
    }

    expect(playCalls.length).toBe(1);
    expect(playCalls[0]).toMatchObject({
      clientTrack: stalled,
      position: 42_000,
      paused: false,
      noReplace: false,
    });
    expect(player.queue.current).toBe(stalled);
    expect(player.queue.tracks.map((t) => t.info.identifier)).toEqual(["next-1"]);
    expect(player.queue.previous.length).toBe(0);

    // Recovered trackStart should suppress duplicate play_history entry
    music.manager.emit("trackStart", player, stalled, {
      type: "TrackStartEvent",
      guildId,
      track: {} as never,
    });
    expect(db.getPlayHistory("u-stuck-user", 10).length).toBe(0);
  });
});
