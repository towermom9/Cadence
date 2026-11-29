import { describe, expect, test } from "bun:test";
import {
  extractYouTubeVideoRenderers,
  parseYouTubeDurationMs,
  parseYouTubeViewCount,
} from "../server/music";
import { buildArtworkCandidates, extractYouTubeId } from "../web/src/components/TrackArtwork";

describe("YouTube artist sort helpers", () => {
  test("parses exact, abbreviated, and localized view count strings", () => {
    expect(parseYouTubeViewCount("1,234,567 views")).toBe(1_234_567);
    expect(parseYouTubeViewCount("2.4M views")).toBe(2_400_000);
    expect(parseYouTubeViewCount("850K views")).toBe(850_000);
    expect(parseYouTubeViewCount("1.5B views")).toBe(1_500_000_000);
    expect(parseYouTubeViewCount("No views")).toBe(0);
    expect(parseYouTubeViewCount(undefined)).toBe(0);
  });

  test("parses mm:ss and hh:mm:ss durations cleanly", () => {
    expect(parseYouTubeDurationMs("3:45")).toBe(225_000);
    expect(parseYouTubeDurationMs("1:02:03")).toBe(3_723_000);
    expect(parseYouTubeDurationMs("LIVE")).toBe(0);
    expect(parseYouTubeDurationMs(undefined)).toBe(0);
  });

  test("extracts videoRenderer items with view counts and published dates from ytInitialData", () => {
    const sample = {
      contents: {
        twoColumnSearchResultsRenderer: {
          primaryContents: {
            sectionListRenderer: {
              contents: [
                {
                  itemSectionRenderer: {
                    contents: [
                      {
                        videoRenderer: {
                          videoId: "dQw4w9WgXcQ",
                          title: { runs: [{ text: "Test Song" }] },
                          ownerText: { runs: [{ text: "Test Artist" }] },
                          lengthText: { simpleText: "3:32" },
                          viewCountText: { simpleText: "15,400,200 views" },
                          publishedTimeText: { simpleText: "2 months ago" },
                          thumbnail: {
                            thumbnails: [{ url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" }],
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    };

    const tracks = extractYouTubeVideoRenderers(sample);
    expect(tracks).toHaveLength(1);
    expect(tracks[0].videoId).toBe("dQw4w9WgXcQ");
    expect(tracks[0].title).toBe("Test Song");
    expect(tracks[0].author).toBe("Test Artist");
    expect(tracks[0].durationMs).toBe(212_000);
    expect(tracks[0].viewCount).toBe(15_400_200);
    expect(tracks[0].publishedText).toBe("2 months ago");
  });
});

describe("TrackArtwork YouTube ID & candidate safety", () => {
  test("never treats non-YouTube 11-char identifiers as YouTube thumbnails", () => {
    const scTrack = {
      identifier: "AbCdEf12345",
      sourceName: "soundcloud",
      uri: "https://soundcloud.com/example/song",
      artworkUrl: null,
    };
    expect(extractYouTubeId(scTrack)).toBeNull();
    expect(buildArtworkCandidates(scTrack)).toEqual([]);

    const spTrack = {
      identifier: "AbCdEf12345",
      sourceName: "spotify",
      uri: "https://open.spotify.com/track/AbCdEf12345",
      artworkUrl: "https://i.scdn.co/image/abc",
    };
    expect(extractYouTubeId(spTrack)).toBeNull();
    const spCandidates = buildArtworkCandidates(spTrack);
    expect(spCandidates.some((c) => c.includes("ytimg.com"))).toBe(false);
    expect(spCandidates[0]).toBe("https://i.scdn.co/image/abc");
  });

  test("extracts YouTube thumbnails reliably for genuine YouTube / YT Music tracks", () => {
    const ytTrack = {
      identifier: "dQw4w9WgXcQ",
      sourceName: "youtube",
      uri: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      artworkUrl: null,
    };
    expect(extractYouTubeId(ytTrack)).toBe("dQw4w9WgXcQ");
    const candidates = buildArtworkCandidates(ytTrack);
    expect(candidates[0]).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");
  });
});
