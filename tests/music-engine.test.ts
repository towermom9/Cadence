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
const { MusicQuizManager } = await import("../server/quiz");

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
  const filterState = {
    resetCalls: 0,
    clearEqCalls: 0,
    eqCalls: [] as Array<Array<{ band: number; gain: number }>>,
    audioOutputs: [] as string[],
    speeds: [] as number[],
    pitches: [] as number[],
    normToggles: 0,
    echoToggles: 0,
  };
  const flags = {
    nightcore: false,
    vaporwave: false,
    rotation: false,
    karaoke: false,
    lowPass: false,
    tremolo: false,
    vibrato: false,
    lavalinkLavaDspxPlugin: {
      normalization: false,
      echo: false,
    },
  };
  const state = {
    pauseCalls: 0,
    resumeCalls: 0,
    destroyCalls: 0,
    skipCalls: 0,
    seekCalls: [] as number[],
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
    skip: async () => {
      state.skipCalls += 1;
      if (tracks.length > 0) {
        player.queue.current = tracks.shift() ?? null;
      } else {
        player.queue.current = null;
        player.playing = false;
      }
      return player;
    },
    seek: async (position: number) => {
      state.seekCalls.push(position);
      player.position = position;
      return player;
    },
    filterManager: {
      filters: flags,
      resetFilters: async () => {
        filterState.resetCalls += 1;
        flags.nightcore = false;
        flags.vaporwave = false;
        flags.rotation = false;
        flags.karaoke = false;
        flags.lowPass = false;
        flags.tremolo = false;
        flags.vibrato = false;
        flags.lavalinkLavaDspxPlugin.normalization = false;
        flags.lavalinkLavaDspxPlugin.echo = false;
      },
      clearEQ: async () => {
        filterState.clearEqCalls += 1;
      },
      setEQ: async (bands: Array<{ band: number; gain: number }>) => {
        filterState.eqCalls.push(bands);
      },
      setAudioOutput: async (output: string) => {
        filterState.audioOutputs.push(output);
      },
      setSpeed: async (speed: number) => {
        filterState.speeds.push(speed);
      },
      setPitch: async (pitch: number) => {
        filterState.pitches.push(pitch);
      },
      toggleNightcore: async () => {
        flags.nightcore = !flags.nightcore;
      },
      toggleVaporwave: async () => {
        flags.vaporwave = !flags.vaporwave;
      },
      toggleRotation: async () => {
        flags.rotation = !flags.rotation;
      },
      toggleKaraoke: async () => {
        flags.karaoke = !flags.karaoke;
      },
      toggleLowPass: async () => {
        flags.lowPass = !flags.lowPass;
      },
      toggleTremolo: async () => {
        flags.tremolo = !flags.tremolo;
      },
      toggleVibrato: async () => {
        flags.vibrato = !flags.vibrato;
      },
      lavalinkLavaDspxPlugin: {
        toggleNormalization: async () => {
          filterState.normToggles += 1;
          flags.lavalinkLavaDspxPlugin.normalization = !flags.lavalinkLavaDspxPlugin.normalization;
        },
        toggleEcho: async () => {
          filterState.echoToggles += 1;
          flags.lavalinkLavaDspxPlugin.echo = !flags.lavalinkLavaDspxPlugin.echo;
        },
      },
    },
  };

  return {
    player: player as unknown as Player,
    playCalls,
    state,
    filterState,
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

  test("smart queue cleanup ops modify only manual tracks and keep Autoplay tail untouched", async () => {
    const guildId = "g-smart-queue";
    const music = createMusic(new Map());
    const { player } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    const auto1 = makeLavalinkTrack("a-tail-1", { isAutoplay: true, requesterId: "absent-auto" });
    const auto2 = makeLavalinkTrack("a-tail-2", { isAutoplay: true, requesterId: "absent-auto" });

    // 1. removeDuplicates removes duplicates matching current and earlier manual tracks
    player.queue.current = makeLavalinkTrack("dup-cur");
    await player.queue.add([
      makeLavalinkTrack("dup-cur"),
      makeLavalinkTrack("m1"),
      makeLavalinkTrack("m2"),
      makeLavalinkTrack("m1"),
      makeLavalinkTrack("m3"),
      auto1,
      auto2,
    ]);
    expect(await music.removeDuplicates(guildId)).toBe(2);
    expect(player.queue.tracks.map((t) => t.info.identifier)).toEqual([
      "m1",
      "m2",
      "m3",
      "a-tail-1",
      "a-tail-2",
    ]);

    // 2. removeByAbsentUsers drops tracks from absent users while keeping present & autoplay
    player.queue.tracks.splice(
      0,
      player.queue.tracks.length,
      makeLavalinkTrack("u-stay-1", { requesterId: "present-1" }),
      makeLavalinkTrack("u-gone-1", { requesterId: "absent-1" }),
      makeLavalinkTrack("u-stay-2", { requesterId: "present-2" }),
      makeLavalinkTrack("u-gone-2", { requesterId: "absent-2" }),
      auto1,
      auto2
    );
    expect(await music.removeByAbsentUsers(guildId, new Set(["present-1", "present-2"]))).toBe(2);
    expect(player.queue.tracks.map((t) => t.info.identifier)).toEqual([
      "u-stay-1",
      "u-stay-2",
      "a-tail-1",
      "a-tail-2",
    ]);

    // 3. removeRange removes 1-indexed inclusive manual slice without touching autoplay
    player.queue.tracks.splice(
      0,
      player.queue.tracks.length,
      makeLavalinkTrack("r1"),
      makeLavalinkTrack("r2"),
      makeLavalinkTrack("r3"),
      makeLavalinkTrack("r4"),
      auto1
    );
    expect(await music.removeRange(guildId, 2, 3)).toBe(2);
    expect(player.queue.tracks.map((t) => t.info.identifier)).toEqual([
      "r1",
      "r4",
      "a-tail-1",
    ]);

    // 4. reverseQueue reverses manual tracks only
    player.queue.tracks.splice(
      0,
      player.queue.tracks.length,
      makeLavalinkTrack("v1"),
      makeLavalinkTrack("v2"),
      makeLavalinkTrack("v3"),
      auto1
    );
    expect(await music.reverseQueue(guildId)).toBe(3);
    expect(player.queue.tracks.map((t) => t.info.identifier)).toEqual([
      "v3",
      "v2",
      "v1",
      "a-tail-1",
    ]);

    // 5. bumpTrack moves manual track to index 0 and keeps autoplay untouched
    const bumped = await music.bumpTrack(guildId, 3);
    expect(bumped.identifier).toBe("v1");
    expect(player.queue.tracks.map((t) => t.info.identifier)).toEqual([
      "v1",
      "v3",
      "v2",
      "a-tail-1",
    ]);
    await expect(music.bumpTrack(guildId, 4)).rejects.toThrow("out of range");
  });

  test("castVoteAction handles skip, pause, stop, and loop thresholds and clears votes on pass and trackStart", async () => {
    const guildId = "g-vote-actions";
    db.updateGuildSettings(guildId, {
      voteSkipEnabled: true,
      voteSkipPercent: 60,
      ignoreDeafenedListeners: false,
    });
    // 3 listeners * 60% = ceil(1.8) = 2 votes required
    const membersMap = new Map<string, MockVcMember[]>([
      [guildId, [makeMember("v1"), makeMember("v2"), makeMember("v3")]],
    ]);
    const music = createMusic(membersMap);
    const { player, state } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);
    player.queue.current = makeLavalinkTrack("cur");
    await player.queue.add(makeLavalinkTrack("next-a"));

    // Pause vote: 1/2 pending, 2/2 passes and toggles pause
    const p1 = await music.castVoteAction(guildId, "v1", "pause");
    expect(p1).toEqual({ passed: false, voters: 1, required: 2, alreadyVoted: false });
    const pDup = await music.castVoteAction(guildId, "v1", "pause");
    expect(pDup.alreadyVoted).toBe(true);
    expect(pDup.passed).toBe(false);
    const p2 = await music.castVoteAction(guildId, "v2", "pause");
    expect(p2.passed).toBe(true);
    expect(state.pauseCalls).toBe(1);
    expect(player.paused).toBe(true);

    // Loop vote: off -> queue on 2/2 pass
    const l1 = await music.castVoteAction(guildId, "v1", "loop");
    expect(l1.passed).toBe(false);
    const l2 = await music.castVoteAction(guildId, "v3", "loop");
    expect(l2.passed).toBe(true);
    expect(music.getRepeatMode(guildId)).toBe("queue");

    // Pending skip vote clears on trackStart
    await music.castVoteAction(guildId, "v1", "skip");
    expect(music.getVoteSkipState(guildId).voters).toEqual(["v1"]);
    music.manager.emit("trackStart", player, makeLavalinkTrack("new-t"), {
      type: "TrackStartEvent",
      guildId,
      track: {} as never,
    });
    expect(music.getVoteSkipState(guildId).voters).toEqual([]);

    // Skip vote passes on 2/2
    await music.castVoteAction(guildId, "v1", "skip");
    const s2 = await music.castVoteAction(guildId, "v2", "skip");
    expect(s2.passed).toBe(true);
    expect(state.skipCalls).toBe(1);

    // Stop vote passes on 2/2 and dismisses queue
    player.queue.current = makeLavalinkTrack("stop-me");
    await music.castVoteAction(guildId, "v1", "stop");
    const st2 = await music.castVoteAction(guildId, "v2", "stop");
    expect(st2.passed).toBe(true);
    expect(player.playing).toBe(false);
    expect(player.queue.tracks.length).toBe(0);
  });

  test("supports stackable toggleFilter/applyFilter, clamped setEqualizerBands, setAudioOutput, and clearFilters", async () => {
    const guildId = "g-filters";
    const music = createMusic(new Map());
    const { player, filterState } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    const after8d = await music.toggleFilter(guildId, "8d");
    expect(after8d).toContain("8d");

    await music.applyFilter(guildId, "echo", { stack: true });
    const afterBass = await music.toggleFilter(guildId, "bassboost");
    expect(afterBass).toEqual(expect.arrayContaining(["8d", "echo", "bassboost"]));

    // Toggle off removes only that filter
    const afterToggleOff = await music.toggleFilter(guildId, "8d");
    expect(afterToggleOff).not.toContain("8d");
    expect(afterToggleOff).toEqual(expect.arrayContaining(["echo", "bassboost"]));

    // Equalizer clamping: bands outside 0..14 ignored, gains clamped to -0.25..1.0
    const mergedEq = await music.setEqualizerBands(guildId, [
      { band: -1, gain: 0.5 },
      { band: 0, gain: 2.5 },
      { band: 1, gain: -0.9 },
      { band: 14, gain: 0.3456 },
      { band: 15, gain: 0.5 },
    ]);
    expect(mergedEq.length).toBe(15);
    expect(mergedEq[0]).toEqual({ band: 0, gain: 1 });
    expect(mergedEq[1]).toEqual({ band: 1, gain: -0.25 });
    expect(mergedEq[14]).toEqual({ band: 14, gain: 0.346 });
    expect(filterState.eqCalls.at(-1)?.map((b) => b.band)).toEqual([0, 1, 14]);

    // Audio output mode
    expect(await music.setAudioOutput(guildId, "mono")).toBe("mono");
    expect(filterState.audioOutputs).toEqual(["mono"]);
    await expect(music.setAudioOutput(guildId, "surround" as never)).rejects.toThrow("Audio output");

    // clearFilters resets activeFilters, eqBands, and audioOutput
    await music.clearFilters(guildId);
    expect(filterState.resetCalls).toBeGreaterThan(0);
    expect(filterState.clearEqCalls).toBeGreaterThan(0);
    const serialized = music.serializePlayer(player);
    expect(serialized.activeFilters).toEqual([]);
    expect(serialized.audioOutput).toBe("stereo");
    expect(serialized.eqBands.every((b) => b.gain === 0)).toBe(true);
  });

  test("MusicQuizManager runs rounds, scores button (+1) and chat (+2/+1) guesses, stops, and destroys cleanly", async () => {
    const guildId = "g-quiz";
    const music = createMusic(new Map());
    const { player } = makeMockPlayer(guildId);
    (music.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    // Stub enqueue/seek/dismissQueue so quiz runs without Lavalink
    music.enqueue = async (_g, _v, tracks) => {
      player.queue.current = makeLavalinkTrack(tracks[0].identifier, {
        title: tracks[0].title,
        author: tracks[0].author,
        duration: tracks[0].duration,
      });
      return {
        added: tracks.length,
        skippedDuplicates: 0,
        skippedBlocked: 0,
        skippedTooLong: 0,
        skippedUserLimit: 0,
        started: true,
        playlistName: null,
        tracks,
      };
    };
    music.seek = async () => {};
    music.dismissQueue = async () => {};

    let roundView!: { round: number; choices: Array<{ index: number; title: string }>; track: TrackDTO };
    let endReason: string | null = null;
    const quiz = new MusicQuizManager(music, {
      onRoundStart: (_g, _tc, view) => {
        roundView = view;
      },
      onQuizEnd: (_g, _tc, res) => {
        endReason = res.reason;
      },
    });

    const pool: TrackDTO[] = [
      makeDto("q1", { title: "Midnight Drive", author: "Synthwave Kid" }),
      makeDto("q2", { title: "Neon Rain", author: "Cyber Fox" }),
      makeDto("q3", { title: "Solar Flare", author: "Orbit Band" }),
      makeDto("q4", { title: "Velvet Sky", author: "Lunar Echo" }),
    ];

    try {
      const status = await quiz.startQuiz({
        guildId,
        voiceChannelId: "vc-1",
        textChannelId: "tc-1",
        hostId: "host-1",
        rounds: 3,
        source: "playlist",
        playlistTracks: pool,
      });
      expect(status.active).toBe(true);
      expect(status.round).toBe(1);
      expect(quiz.hasActiveQuiz(guildId)).toBe(true);

      // Chat artist guess (+1) before title guess
      const artistGuess = quiz.handleChatGuess(guildId, "u-chat", "Chatter", roundView.track.author);
      expect(artistGuess).toEqual({ matched: true, via: "artist", points: 1 });
      // Duplicate artist bonus for same user ignored
      const dupArtist = quiz.handleChatGuess(guildId, "u-chat", "Chatter", roundView.track.author);
      expect(dupArtist.matched).toBe(false);

      // Button guess on correct choice (+1) ends round 1
      const correctChoice = roundView.choices.find((c) => c.title === roundView.track.title)!;
      const btnRes = quiz.submitButtonGuess(guildId, "u-btn", "Clicker", roundView.round, correctChoice.index);
      expect(btnRes.accepted).toBe(true);
      expect(btnRes.correct).toBe(true);
      expect(btnRes.points).toBe(1);

      // Trigger round 2 directly so we can test chat title guess (+2) without waiting 2.5s
      const session = (quiz as unknown as { sessions: Map<string, { nextRoundTimer?: ReturnType<typeof setTimeout> }> }).sessions.get(guildId)!;
      if (session.nextRoundTimer) clearTimeout(session.nextRoundTimer);
      await (quiz as unknown as { startNextRound: (s: unknown) => Promise<void> }).startNextRound(session);

      const titleGuess = quiz.handleChatGuess(guildId, "u-chat", "Chatter", roundView.track.title);
      expect(titleGuess).toEqual({ matched: true, via: "title", points: 2 });

      const afterScores = quiz.getStatus(guildId)!.scores;
      expect(afterScores.find((s) => s.userId === "u-chat")?.score).toBe(3);
      expect(afterScores.find((s) => s.userId === "u-btn")?.score).toBe(1);

      // stopQuiz cleans up session
      const stopped = quiz.stopQuiz(guildId, { stopPlayback: false });
      expect(stopped?.reason).toBe("stopped");
      expect(endReason).toBe("stopped");
      expect(quiz.hasActiveQuiz(guildId)).toBe(false);

      // destroy stops any active quiz without throwing
      await quiz.startQuiz({
        guildId: "g-quiz-2",
        voiceChannelId: "vc-1",
        textChannelId: "tc-1",
        hostId: "host-1",
        rounds: 3,
        source: "playlist",
        playlistTracks: pool,
      });
      expect(quiz.hasActiveQuiz("g-quiz-2")).toBe(true);
      quiz.destroy();
      expect(quiz.hasActiveQuiz("g-quiz-2")).toBe(false);
    } finally {
      quiz.destroy();
    }
  });

  test("persists guild volume across setVolume, playerDestroy (leave), and ensurePlayer (rejoin)", async () => {
    const guildId = "g-vol-persist";
    const dbInst = db;
    const svc = createMusic(new Map());
    try {
      const { uiVolumeToLavalink } = await import("../shared/volume");
      let activePlayer: Record<string, unknown> | null = null;
      const createdVolumes: number[] = [];
      const rpcVolumes: number[] = [];

      const mgr = svc.manager as unknown as {
        getPlayer: (id: string) => unknown;
        createPlayer: (opts: {
          guildId: string;
          voiceChannelId: string;
          textChannelId: string;
          volume: number;
        }) => unknown;
        emit: (event: string, ...args: unknown[]) => boolean;
      };

      const origGetPlayer = mgr.getPlayer.bind(mgr);
      const origCreatePlayer = mgr.createPlayer.bind(mgr);
      mgr.getPlayer = (id: string) => (id === guildId ? activePlayer : origGetPlayer(id));
      mgr.createPlayer = (opts) => {
        if (opts.guildId !== guildId) return origCreatePlayer(opts);
        createdVolumes.push(opts.volume);
        const p = {
          guildId: opts.guildId,
          voiceChannelId: opts.voiceChannelId,
          textChannelId: opts.textChannelId,
          connected: false,
          playing: false,
          paused: false,
          position: 0,
          repeatMode: "off",
          volume: opts.volume,
          queue: { current: null, tracks: [], previous: [] },
          connect: async () => {
            p.connected = true;
          },
          setVolume: async (v: number) => {
            rpcVolumes.push(v);
            p.volume = v;
            return p;
          },
        };
        activePlayer = p;
        return p;
      };

      // Initial join uses default 100
      await svc.ensurePlayer(guildId, "vc-1", "tc-1");
      expect(createdVolumes[0]).toBe(uiVolumeToLavalink(100));

      // Change volume via setVolume -> persisted in SQLite
      await svc.setVolume(guildId, 37);
      expect(rpcVolumes.at(-1)).toBe(uiVolumeToLavalink(37));
      expect(dbInst.getGuildSettings(guildId).defaultVolume).toBe(37);

      // Simulate rapid UI volume update flushed on playerDestroy (leave)
      const uiVolMap = (svc as unknown as { uiVolumes: Map<string, number> }).uiVolumes;
      uiVolMap.set(guildId, 62);
      const destroyed = activePlayer!;
      activePlayer = null;
      mgr.emit("playerDestroy", destroyed);

      expect(dbInst.getGuildSettings(guildId).defaultVolume).toBe(62);
      expect(svc.getUiVolume(guildId)).toBe(62);
      expect(svc.serializePlayer(guildId).volume).toBe(62);

      // Rejoin creates new Lavalink player with persisted volume
      await svc.ensurePlayer(guildId, "vc-1", "tc-1");
      expect(createdVolumes[1]).toBe(uiVolumeToLavalink(62));
      expect(svc.getUiVolume(guildId)).toBe(62);
    } finally {
      await svc.destroy();
    }
  });

  test("getHumanListenerCount treats deaf/selfDeaf/serverDeaf consistently when ignoreDeafenedListeners is enabled", () => {
    const guildId = "g-deaf-count";
    db.updateGuildSettings(guildId, { pauseOnEmpty: true, ignoreDeafenedListeners: true });
    const membersMap = new Map<string, MockVcMember[]>([
      [
        guildId,
        [
          {
            ...makeMember("u-deaf-flag", false),
            voice: { deaf: true, selfDeaf: false, serverDeaf: false },
          },
          {
            ...makeMember("u-self-deaf", false),
            voice: { deaf: false, selfDeaf: true, serverDeaf: false },
          },
          {
            ...makeMember("u-server-deaf", false),
            voice: { deaf: false, selfDeaf: false, serverDeaf: true },
          },
        ],
      ],
    ]);
    const svc = createMusic(membersMap);
    expect(svc.getHumanListenerCount(guildId, "vc-1")).toBe(0);

    // Turning off ignoreDeafenedListeners counts them again
    db.updateGuildSettings(guildId, { ignoreDeafenedListeners: false });
    expect(svc.getHumanListenerCount(guildId, "vc-1")).toBe(3);
  });

  test("handleVoiceChannelEmpty preserves overrideVcId and prefers guild.members.me VC when player.voiceChannelId is stale", async () => {
    const guildId = "g-stale-vc-move";
    db.updateGuildSettings(guildId, { pauseOnEmpty: true, pauseOnEmptySeconds: 0 });

    const channelMembers = new Map<string, MockVcMember[]>([
      ["vc-old", [makeMember("u-1")]],
      ["vc-new", []],
    ]);
    const meVoice = { channelId: "vc-new" as string | null };
    const multiVcClient = {
      user: {
        id: "bot-1",
        username: "Cadence",
        globalName: "Cadence",
        displayAvatarURL: () => "https://example.com/bot.png",
      },
      guilds: {
        cache: {
          get: (id: string) => {
            if (id !== guildId) return undefined;
            return {
              id: guildId,
              name: "Multi VC Guild",
              ownerId: "guild-owner",
              members: {
                cache: { get: () => undefined },
                me: { voice: meVoice },
              },
              channels: {
                cache: {
                  get: (vcId: string) => {
                    const list = channelMembers.get(vcId);
                    if (!list) return undefined;
                    return {
                      id: vcId,
                      name: vcId,
                      isVoiceBased: () => true,
                      members: {
                        values: () => list.values(),
                        filter: (pred: (m: MockVcMember) => boolean) => {
                          const filtered = list.filter(pred);
                          return {
                            size: filtered.length,
                            has: (mid: string) => filtered.some((m) => m.id === mid),
                            map: <R>(fn: (m: MockVcMember) => R) => filtered.map(fn),
                          };
                        },
                      },
                    };
                  },
                },
              },
              shard: { send: () => {} },
            };
          },
        },
      },
    } as unknown as Client;

    const svc = new MusicService(multiVcClient, db);
    const { player, state } = makeMockPlayer(guildId);
    // Simulate lavalink-client still pointing to the previously occupied VC
    player.voiceChannelId = "vc-old";
    player.queue.current = makeLavalinkTrack("t-move");
    (svc.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    svc.handleVoiceChannelEmpty(guildId, "vc-new");
    await new Promise((r) => setTimeout(r, 10));

    expect(state.pauseCalls).toBe(1);
    expect(player.paused).toBe(true);
    expect(svc.serializePlayer(guildId).autoPausedEmptyVc).toBe(true);

    await svc.destroy();
  });

  test("pauseForEmptyVoice rolls back optimistic player.paused/playing state when player.pause() fails", async () => {
    const guildId = "g-pause-fail-rollback";
    db.updateGuildSettings(guildId, { pauseOnEmpty: true, pauseOnEmptySeconds: 0 });
    const membersMap = new Map<string, MockVcMember[]>([[guildId, []]]);
    const svc = createMusic(membersMap);
    const { player } = makeMockPlayer(guildId);
    player.queue.current = makeLavalinkTrack("t-fail");
    player.playing = true;
    player.paused = false;

    let attempts = 0;
    (player as unknown as { pause: () => Promise<Player> }).pause = async () => {
      attempts += 1;
      // Match lavalink-client's optimistic mutation before awaiting updatePlayer
      player.paused = true;
      player.playing = false;
      if (attempts === 1) {
        throw new Error("Transient Lavalink REST error");
      }
      return player;
    };
    (svc.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    svc.handleVoiceChannelEmpty(guildId, "vc-1");
    await new Promise((r) => setTimeout(r, 10));

    // Local flags must be rolled back so future checks can still pause
    expect(attempts).toBe(1);
    expect(player.paused).toBe(false);
    expect(player.playing).toBe(true);
    expect(svc.serializePlayer(guildId).autoPausedEmptyVc).toBe(false);

    // Next empty-VC trigger succeeds
    svc.handleVoiceChannelEmpty(guildId, "vc-1");
    await new Promise((r) => setTimeout(r, 10));

    expect(attempts).toBe(2);
    expect(player.paused).toBe(true);
    expect(svc.serializePlayer(guildId).autoPausedEmptyVc).toBe(true);

    await svc.destroy();
  });

  test("pauseForEmptyVoice ignores stale pause completion when a listener rejoins mid-flight", async () => {
    const guildId = "g-rejoin-race";
    db.updateGuildSettings(guildId, {
      pauseOnEmpty: true,
      pauseOnEmptySeconds: 0,
      stay247: false,
      emptyVcDisconnectMinutes: 30,
    });
    const membersMap = new Map<string, MockVcMember[]>([[guildId, []]]);
    const toasts: string[] = [];
    const statuses: string[] = [];
    const svc = new MusicService(
      makeMockClient(membersMap),
      db,
      undefined,
      (_g, _lvl, msg) => toasts.push(msg)
    );
    svc.setVoiceStatusHandler((_g, msg) => statuses.push(msg));

    const { player, state } = makeMockPlayer(guildId);
    player.queue.current = makeLavalinkTrack("t-race");
    player.playing = true;
    player.paused = false;

    let resolvePause!: () => void;
    (player as unknown as { pause: () => Promise<Player> }).pause = () => {
      state.pauseCalls += 1;
      player.paused = true;
      player.playing = false;
      return new Promise<Player>((resolve) => {
        resolvePause = () => resolve(player);
      });
    };
    (svc.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    // 1. VC empties -> pause request in flight
    svc.handleVoiceChannelEmpty(guildId, "vc-1");
    expect(state.pauseCalls).toBe(1);

    // 2. Listener rejoins before pause() resolves
    membersMap.set(guildId, [makeMember("u-rejoin")]);
    svc.handleVoiceChannelOccupied(guildId);
    await new Promise((r) => setTimeout(r, 10));
    expect(state.resumeCalls).toBe(1);
    expect(player.paused).toBe(false);

    // 3. Original pause() resolves late -> must NOT schedule disconnect or post paused toast/status
    resolvePause();
    await new Promise((r) => setTimeout(r, 10));

    expect(toasts.some((m) => /Paused playback/i.test(m))).toBe(false);
    expect(statuses.some((m) => /playback paused/i.test(m))).toBe(false);
    expect(svc.serializePlayer(guildId).autoPausedEmptyVc).toBe(false);

    await svc.destroy();
  });

  test("trackEnd while auto-paused in empty VC holds the track instead of skipping and restores it on rejoin", async () => {
    const guildId = "g-hold-empty-vc";
    db.updateGuildSettings(guildId, {
      pauseOnEmpty: true,
      pauseOnEmptySeconds: 0,
      stay247: true,
      autoplay: true,
      ignoreDeafenedListeners: true,
    });
    const membersMap = new Map<string, MockVcMember[]>([[guildId, []]]);
    const svc = createMusic(membersMap);
    const { player, playCalls } = makeMockPlayer(guildId);
    const track1 = makeLavalinkTrack("t-held-1");
    const track2 = makeLavalinkTrack("t-held-2");
    player.queue.current = track1;
    player.queue.tracks.push(track2);
    player.position = 42_000;
    player.playing = true;
    player.paused = false;
    (svc.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    // 1. VC empties -> auto-pauses
    svc.handleVoiceChannelEmpty(guildId, "vc-1");
    await new Promise((r) => setTimeout(r, 10));
    expect(player.paused).toBe(true);
    expect(svc.serializePlayer(guildId).autoPausedEmptyVc).toBe(true);

    // 2. Simulate Lavalink TrackEnd (e.g., stream cleanup while paused): lavalink-client shifts queue first
    player.queue.previous.unshift(track1);
    player.queue.current = player.queue.tracks.shift()!;
    svc.manager.emit("trackEnd", player, track1, {
      type: "TrackEndEvent",
      guildId,
      reason: "cleanup",
    } as never);

    // Synchronously right after emit("trackEnd"), player.queue.current must be null so lavalink-client skips autoSkip
    expect(player.queue.current).toBeNull();
    expect(player.queue.tracks[0]).toBe(track2);
    expect(player.queue.previous.length).toBe(0);

    // After microtask, held track is restored as current while staying paused
    await new Promise((r) => setTimeout(r, 10));
    expect(player.queue.current).toBe(track1);
    expect(player.queue.tracks[0]).toBe(track2);
    expect(player.paused).toBe(true);

    // Diagnostics snapshot reports holdingPausedTrack and empty-VC state accurately
    const diag = svc.getDiagnosticsSnapshot().find((d) => d.guildId === guildId);
    expect(diag).toBeDefined();
    expect(diag?.autoPausedEmptyVc).toBe(true);
    expect(diag?.holdingPausedTrack).toBe(true);
    expect(diag?.listeners.eligibleHumans).toBe(0);
    expect(diag?.settings.pauseOnEmpty).toBe(true);

    // 3. Listener joins -> replays held track at saved position instead of skipping to track2
    membersMap.set(guildId, [makeMember("u-back")]);
    svc.handleVoiceChannelOccupied(guildId);
    await new Promise((r) => setTimeout(r, 10));

    expect(playCalls.length).toBe(1);
    expect(playCalls[0]).toMatchObject({
      clientTrack: track1,
      position: 42_000,
      paused: false,
      noReplace: false,
    });
    expect(player.queue.tracks[0]).toBe(track2);

    await svc.destroy();
  });

  test("Lavalink node configures 60s requestSignalTimeoutMS for multi-page playlist imports and holds manually paused tracks on cleanup", async () => {
    const guildId = "g-manual-cleanup-and-timeout";
    const membersMap = new Map<string, MockVcMember[]>([[guildId, [makeMember("u-1")]]]);
    const svc = createMusic(membersMap);

    const mainNode = svc.manager.nodeManager.nodes.get("main");
    expect(mainNode?.options.requestSignalTimeoutMS).toBeGreaterThanOrEqual(60_000);

    const { player, playCalls } = makeMockPlayer(guildId);
    const track1 = makeLavalinkTrack("t-manual-1");
    const track2 = makeLavalinkTrack("t-manual-2");
    player.queue.current = track1;
    player.queue.tracks.push(track2);
    player.position = 19_500;
    player.paused = true;
    player.playing = false;
    (svc.manager as unknown as { players: Map<string, Player> }).players.set(guildId, player);

    // Lavalink ~70s paused-track cleanup emits TrackEnd (cleanup) while manually paused
    player.queue.previous.unshift(track1);
    player.queue.current = player.queue.tracks.shift()!;
    svc.manager.emit("trackEnd", player, track1, {
      type: "TrackEndEvent",
      guildId,
      reason: "cleanup",
    } as never);

    expect(player.queue.current).toBeNull();
    expect(player.queue.tracks[0]).toBe(track2);

    await new Promise((r) => setTimeout(r, 10));
    expect(player.queue.current).toBe(track1);
    expect(player.paused).toBe(true);

    // Manual resume replays the held track from its saved timestamp
    await svc.togglePause(guildId);
    expect(playCalls.length).toBe(1);
    expect(playCalls[0]).toMatchObject({
      clientTrack: track1,
      position: 19_500,
      paused: false,
      noReplace: false,
    });

    await svc.destroy();
  });
});
