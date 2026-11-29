import { describe, expect, test } from "bun:test";
import type { TrackDTO } from "../shared/types";
import {
  doesTrackMatchArtist,
  isOfficialMusicVideoTitle,
  matchesTrackBlacklist,
} from "../server/music";

function makeTrack(overrides: Partial<TrackDTO>): TrackDTO {
  return {
    encoded: "",
    identifier: "test-id-1",
    title: "Sample Song",
    author: "Sample Artist",
    duration: 200_000,
    uri: "https://www.youtube.com/watch?v=test-id-1",
    artworkUrl: null,
    sourceName: "youtube",
    isStream: false,
    ...overrides,
  };
}

describe("server/music matching, YTM video filter & blacklist helpers", () => {
  test("doesTrackMatchArtist rejects unrelated superstring channels like LimeAndToys or Super Lime for Lime", () => {
    expect(
      doesTrackMatchArtist(
        makeTrack({
          title: "Color Balls & Sing a Song! | Finger Family Nursery Rhymes",
          author: "LimeAndToys",
        }),
        "Lime"
      )
    ).toBe(false);

    expect(
      doesTrackMatchArtist(
        makeTrack({
          title: "Funny hot chocolate pool | Super Lime",
          author: "LimeAndToys",
        }),
        "Lime"
      )
    ).toBe(false);

    expect(
      doesTrackMatchArtist(
        makeTrack({
          title: "Sublime Santeria",
          author: "Sublime",
        }),
        "Lime"
      )
    ).toBe(false);
  });

  test("doesTrackMatchArtist accepts exact artist, Topic channels, Official channels, collaborations, and explicit credits", () => {
    expect(
      doesTrackMatchArtist(makeTrack({ title: "Babe We're Gonna Love Tonite", author: "Lime" }), "Lime")
    ).toBe(true);

    expect(
      doesTrackMatchArtist(
        makeTrack({ title: "Your Love", author: "Lime - Topic" }),
        "Lime"
      )
    ).toBe(true);

    expect(
      doesTrackMatchArtist(
        makeTrack({ title: "Unexpected Lovers", author: "Lime Official" }),
        "Lime"
      )
    ).toBe(true);

    expect(
      doesTrackMatchArtist(
        makeTrack({ title: "Collab Song", author: "Lime & LilyPichu" }),
        "Lime"
      )
    ).toBe(true);

    expect(
      doesTrackMatchArtist(
        makeTrack({ title: "Lime - Angel Eyes (Original Mix)", author: "Disco Classics" }),
        "Lime"
      )
    ).toBe(true);

    expect(
      doesTrackMatchArtist(
        makeTrack({ title: "Night Drive (feat. Lime)", author: "Synth Artist" }),
        "Lime"
      )
    ).toBe(true);
  });

  test("isOfficialMusicVideoTitle detects Official Video / Music Video / MV tags without false positives", () => {
    expect(isOfficialMusicVideoTitle("Song Title (Official Music Video)")).toBe(true);
    expect(isOfficialMusicVideoTitle("Song Title (Official Video)")).toBe(true);
    expect(isOfficialMusicVideoTitle("Song Title [Official MV]")).toBe(true);
    expect(isOfficialMusicVideoTitle("Song Title (Music Video)")).toBe(true);
    expect(isOfficialMusicVideoTitle("Song Title [MV]")).toBe(true);
    expect(isOfficialMusicVideoTitle("Song Title (Official 4K Video)")).toBe(true);

    // Non-music-video titles should remain allowed
    expect(isOfficialMusicVideoTitle("Video Killed the Radio Star")).toBe(false);
    expect(isOfficialMusicVideoTitle("Song Title (Official Audio)")).toBe(false);
    expect(isOfficialMusicVideoTitle("Song Title (Official Lyric Video)")).toBe(false);
    expect(isOfficialMusicVideoTitle("Regular Track Name")).toBe(false);
  });

  test("matchesTrackBlacklist matches by identifier, URI, author, or title case-insensitively", () => {
    const track = makeTrack({
      identifier: "dQw4w9WgXcQ",
      title: "Never Gonna Give You Up (10 Hour Loop)",
      author: "Rick Astley",
      uri: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });

    expect(matchesTrackBlacklist(track, ["dqw4w9wgxcq"])).toBe("dqw4w9wgxcq");
    expect(matchesTrackBlacklist(track, ["rick astley"])).toBe("rick astley");
    expect(matchesTrackBlacklist(track, ["10 hour"])).toBe("10 hour");
    expect(matchesTrackBlacklist(track, ["unrelated-term"])).toBeNull();
    expect(matchesTrackBlacklist(track, [])).toBeNull();
  });
});
