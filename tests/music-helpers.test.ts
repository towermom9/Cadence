import { describe, expect, test } from "bun:test";
import type { TrackDTO } from "../shared/types";
import {
  doesTrackMatchArtist,
  extractChannelPopularContinuationToken,
  extractYouTubeChannelVideos,
  extractYouTubeVideoId,
  isOfficialMusicVideoTitle,
  matchesTrackBlacklist,
  normalizeYouTubeChannelUrl,
  shouldUseTrackChannelForArtist,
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

  test("extractYouTubeVideoId extracts 11-char IDs from identifiers and YouTube/YTM URLs", () => {
    expect(extractYouTubeVideoId("JM9u4nsGLSs")).toBe("JM9u4nsGLSs");
    expect(extractYouTubeVideoId("", "https://www.youtube.com/watch?v=BOokFwrmri4&t=12")).toBe(
      "BOokFwrmri4"
    );
    expect(extractYouTubeVideoId("sp-track-1", "https://music.youtube.com/watch?v=JM9u4nsGLSs")).toBe(
      "JM9u4nsGLSs"
    );
    expect(extractYouTubeVideoId(null, "https://youtu.be/dQw4w9WgXcQ?si=abc")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeVideoId("not-an-id", "https://open.spotify.com/track/123")).toBeNull();
  });

  test("normalizeYouTubeChannelUrl canonicalizes valid channel URLs and rejects non-YouTube hosts", () => {
    expect(normalizeYouTubeChannelUrl("http://www.youtube.com/@creator/videos")).toBe(
      "https://www.youtube.com/@creator"
    );
    expect(normalizeYouTubeChannelUrl("https://youtube.com/channel/UC1234567890abcdefghij/featured")).toBe(
      "https://www.youtube.com/channel/UC1234567890abcdefghij"
    );
    expect(normalizeYouTubeChannelUrl("https://evil.example.com/@creator")).toBeNull();
    expect(normalizeYouTubeChannelUrl("https://www.youtube.com/watch?v=JM9u4nsGLSs")).toBeNull();
  });

  test("shouldUseTrackChannelForArtist matches owning channels while rejecting mismatched collaborators", () => {
    expect(
      shouldUseTrackChannelForArtist({
        requestedArtist: "Lime",
        trackAuthor: "Lime",
        channelAuthorName: "Lime",
        channelUrl: "https://www.youtube.com/@limedayo",
      })
    ).toBe(true);

    expect(
      shouldUseTrackChannelForArtist({
        requestedArtist: "Artist A",
        trackAuthor: "Artist A - Topic",
        channelAuthorName: "Artist A - Topic",
        channelUrl: "https://www.youtube.com/channel/UC1234567890abcdefghij",
      })
    ).toBe(true);

    // Single-author song with decorated YouTube channel name still resolves to the linked channel
    expect(
      shouldUseTrackChannelForArtist({
        requestedArtist: "Creator",
        trackAuthor: "Creator",
        channelAuthorName: "Creator ✦ Ch.",
        channelUrl: "https://www.youtube.com/@creator_ch",
      })
    ).toBe(true);

    // Multi-artist collab: clicking Artist B on a video uploaded by Artist A must NOT open Artist A's channel
    expect(
      shouldUseTrackChannelForArtist({
        requestedArtist: "Artist B",
        trackAuthor: "Artist A & Artist B",
        channelAuthorName: "Artist A",
        channelUrl: "https://www.youtube.com/@artist_a",
      })
    ).toBe(false);
  });

  test("extractYouTubeChannelVideos parses both modern lockupViewModel and classic videoRenderer grids", () => {
    const sampleData = {
      contents: [
        {
          richItemRenderer: {
            content: {
              lockupViewModel: {
                contentId: "BOokFwrmri4",
                contentImage: {
                  thumbnailViewModel: {
                    overlays: [
                      {
                        thumbnailBottomOverlayViewModel: {
                          badges: [{ thumbnailBadgeViewModel: { text: "3:22" } }],
                        },
                      },
                    ],
                  },
                },
                metadata: {
                  lockupMetadataViewModel: {
                    title: { content: "Sample Cover Song" },
                    metadata: {
                      contentMetadataViewModel: {
                        metadataRows: [
                          {
                            metadataParts: [
                              { text: { content: "4.3M views" } },
                              { text: { content: "4 years ago" } },
                            ],
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
          },
        },
        {
          richItemRenderer: {
            content: {
              lockupViewModel: {
                contentId: "JM9u4nsGLSs",
                contentImage: {
                  thumbnailViewModel: {
                    overlays: [
                      {
                        thumbnailBottomOverlayViewModel: {
                          badges: [{ thumbnailBadgeViewModel: { text: "3:23" } }],
                        },
                      },
                    ],
                  },
                },
                metadata: {
                  lockupMetadataViewModel: {
                    title: { content: "Latest Upload" },
                    metadata: {
                      contentMetadataViewModel: {
                        metadataRows: [
                          {
                            metadataParts: [
                              {
                                text: { content: "92K" },
                                accessibilityLabel: "92 thousand views",
                                leadingIcon: { name: "PLAY_ARROW_OUTLINED" },
                              },
                              { text: { content: "7d ago" }, accessibilityLabel: "7 days ago" },
                            ],
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
          },
        },
      ],
    };

    const parsed = extractYouTubeChannelVideos(sampleData, "Channel Name");
    expect(parsed.length).toBe(2);
    expect(parsed[0]).toEqual({
      videoId: "BOokFwrmri4",
      title: "Sample Cover Song",
      author: "Channel Name",
      viewCount: 4_300_000,
      publishedText: "4 years ago",
      durationMs: 202_000,
    });
    expect(parsed[1]).toEqual({
      videoId: "JM9u4nsGLSs",
      title: "Latest Upload",
      author: "Channel Name",
      viewCount: 92_000,
      publishedText: "7d ago",
      durationMs: 203_000,
    });
  });

  test("extractChannelPopularContinuationToken finds Popular token from modern chipBarViewModel", () => {
    const initialData = {
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                selected: true,
                content: {
                  richGridRenderer: {
                    header: {
                      chipBarViewModel: {
                        chips: [
                          {
                            chipViewModel: {
                              text: "Latest",
                              tapCommand: {
                                innertubeCommand: { continuationCommand: { token: "tok-latest" } },
                              },
                            },
                          },
                          {
                            chipViewModel: {
                              text: "Popular",
                              tapCommand: {
                                innertubeCommand: { continuationCommand: { token: "tok-popular" } },
                              },
                            },
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
          ],
        },
      },
    };
    expect(extractChannelPopularContinuationToken(initialData)).toBe("tok-popular");
  });
});
