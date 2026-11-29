import { describe, expect, test } from "bun:test";
import { collectSaveableQueueTracks, interleaveFairQueue } from "../shared/queue";
import type { TrackDTO } from "../shared/types";

function makeTrack(id: string, opts?: Partial<TrackDTO>): TrackDTO {
  return {
    encoded: `enc-${id}`,
    identifier: id,
    title: `Song ${id}`,
    author: "Artist",
    duration: 180_000,
    uri: `https://example.com/${id}`,
    artworkUrl: null,
    sourceName: "youtube",
    isStream: false,
    ...opts,
  };
}

describe("shared/queue collectSaveableQueueTracks", () => {
  test("saves previous (oldest -> newest), current, and manual upcoming tracks while excluding autoplay and streams", () => {
    // lavalink-client stores previous[0] as most-recently-played
    const prevNewest = makeTrack("prev-2");
    const prevOldest = makeTrack("prev-1");
    const prevStream = makeTrack("prev-live", { isStream: true });
    const current = makeTrack("cur");
    const manual1 = makeTrack("man-1");
    const manual2 = makeTrack("man-2");
    const liveTrack = makeTrack("live-1", { isStream: true });
    const auto1 = makeTrack("auto-1", { isAutoplay: true });
    const auto2 = makeTrack("auto-2", { isAutoplay: true });

    const saved = collectSaveableQueueTracks({
      previous: [prevNewest, prevStream, prevOldest],
      current,
      queue: [manual1, liveTrack, manual2, auto1, auto2],
    });

    expect(saved.map((t) => t.identifier)).toEqual([
      "prev-1",
      "prev-2",
      "cur",
      "man-1",
      "man-2",
    ]);
  });

  test("excludes current track when it is a live stream and handles empty sections", () => {
    const saved = collectSaveableQueueTracks({
      previous: [makeTrack("p1")],
      current: makeTrack("radio", { isStream: true }),
      queue: [makeTrack("auto-only", { isAutoplay: true })],
    });

    expect(saved.map((t) => t.identifier)).toEqual(["p1"]);
    expect(
      collectSaveableQueueTracks({ previous: [], current: null, queue: [] })
    ).toEqual([]);
  });
});

describe("shared/queue interleaveFairQueue", () => {
  test("interleaves tracks round-robin by requester while preserving per-user order and keeping autoplay at tail", () => {
    const alice = { id: "u-alice", username: "Alice", avatarUrl: null };
    const bob = { id: "u-bob", username: "Bob", avatarUrl: null };
    const cara = { id: "u-cara", username: "Cara", avatarUrl: null };

    const input = [
      makeTrack("a1", { requester: alice }),
      makeTrack("a2", { requester: alice }),
      makeTrack("a3", { requester: alice }),
      makeTrack("b1", { requester: bob }),
      makeTrack("b2", { requester: bob }),
      makeTrack("c1", { requester: cara }),
      makeTrack("auto1", { isAutoplay: true }),
      makeTrack("auto2", { isAutoplay: true }),
    ];

    const result = interleaveFairQueue(input);
    expect(result.map((t) => t.identifier)).toEqual([
      "a1",
      "b1",
      "c1",
      "a2",
      "b2",
      "a3",
      "auto1",
      "auto2",
    ]);
  });
});
