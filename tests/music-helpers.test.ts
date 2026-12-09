import { describe, expect, test } from "bun:test";
import type { TrackDTO } from "../shared/types";
import {
  extractChannelPopularContinuationToken,
  extractYouTubeChannelVideos,
  extractYouTubeVideoId,
  extractYtmArtistPageData,
  extractYtmNextArtists,
  extractYtmPlaylistTracks,
  isOfficialMusicVideoTitle,
  matchesTrackBlacklist,
  normalizeYouTubeChannelUrl,
  parseYouTubeViewCount,
  pickTracksForAudioPreload,
  pickTracksToPreload,
  shouldUseTrackChannelForArtist,
  shuffleManualQueue,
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

describe("server/music artist page, YTM video filter & blacklist helpers", () => {
  test("parseYouTubeViewCount parses both views and YouTube Music plays counts", () => {
    expect(parseYouTubeViewCount("15M plays")).toBe(15_000_000);
    expect(parseYouTubeViewCount("524K plays")).toBe(524_000);
    expect(parseYouTubeViewCount("4.3M views")).toBe(4_300_000);
    expect(parseYouTubeViewCount("92K")).toBe(92_000);
  });

  test("extractYtmNextArtists reads linked artist browseIds directly from YTM /next", () => {
    const nextPayload = {
      contents: {
        singleColumnMusicWatchNextResultsRenderer: {
          tabbedRenderer: {
            watchNextTabbedResultsRenderer: {
              tabs: [
                {
                  tabRenderer: {
                    content: {
                      musicQueueRenderer: {
                        content: {
                          playlistPanelRenderer: {
                            contents: [
                              {
                                playlistPanelVideoRenderer: {
                                  longBylineText: {
                                    runs: [
                                      {
                                        text: "Artist A",
                                        navigationEndpoint: {
                                          browseEndpoint: { browseId: "UC1111111111111111111111" },
                                        },
                                      },
                                      { text: " & " },
                                      {
                                        text: "Artist B",
                                        navigationEndpoint: {
                                          browseEndpoint: { browseId: "UC2222222222222222222222" },
                                        },
                                      },
                                      { text: " • 93K views" },
                                    ],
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
        },
      },
    };
    expect(extractYtmNextArtists(nextPayload)).toEqual([
      { name: "Artist A", browseId: "UC1111111111111111111111" },
      { name: "Artist B", browseId: "UC2222222222222222222222" },
    ]);
  });

  test("extractYtmArtistPageData and extractYtmPlaylistTracks parse real YTM artist header, songs, and related artists", () => {
    const artistBrowse = {
      header: {
        musicImmersiveHeaderRenderer: {
          title: { runs: [{ text: "Sample Artist" }] },
          monthlyListenerCount: { runs: [{ text: "341K monthly audience" }] },
          thumbnail: {
            musicThumbnailRenderer: {
              thumbnail: {
                thumbnails: [{ url: "https://yt3.googleusercontent.com/artist-img=w544-h544-l90-rj" }],
              },
            },
          },
        },
      },
      contents: {
        singleColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                content: {
                  sectionListRenderer: {
                    contents: [
                      {
                        musicShelfRenderer: {
                          title: { runs: [{ text: "Top songs" }] },
                          bottomEndpoint: {
                            browseEndpoint: { browseId: "VLOLAK5uy_sample_top_songs" },
                          },
                          contents: [],
                        },
                      },
                      {
                        musicCarouselShelfRenderer: {
                          header: {
                            musicCarouselShelfBasicHeaderRenderer: {
                              title: { runs: [{ text: "Singles & EPs" }] },
                            },
                          },
                          contents: [
                            {
                              musicTwoRowItemRenderer: {
                                title: { runs: [{ text: "Latest Single" }] },
                                subtitle: { runs: [{ text: "Single • 2026" }] },
                                thumbnailOverlay: {
                                  musicItemThumbnailOverlayRenderer: {
                                    content: {
                                      musicPlayButtonRenderer: {
                                        playNavigationEndpoint: {
                                          watchPlaylistEndpoint: {
                                            playlistId: "OLAK5uy_latest_single",
                                          },
                                        },
                                      },
                                    },
                                  },
                                },
                              },
                            },
                          ],
                        },
                      },
                      {
                        musicCarouselShelfRenderer: {
                          header: {
                            musicCarouselShelfBasicHeaderRenderer: {
                              title: { runs: [{ text: "Fans might also like" }] },
                            },
                          },
                          contents: [
                            {
                              musicTwoRowItemRenderer: {
                                title: { runs: [{ text: "Related Creator" }] },
                                subtitle: { runs: [{ text: "242K monthly audience" }] },
                                navigationEndpoint: {
                                  browseEndpoint: { browseId: "UC9999999999999999999999" },
                                },
                                thumbnailRenderer: {
                                  musicThumbnailRenderer: {
                                    thumbnail: {
                                      thumbnails: [
                                        { url: "https://yt3.googleusercontent.com/rel-img=w544-h544" },
                                      ],
                                    },
                                  },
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
          ],
        },
      },
    };

    const page = extractYtmArtistPageData(artistBrowse, "Fallback");
    expect(page).not.toBeNull();
    expect(page!.name).toBe("Sample Artist");
    expect(page!.subtitle).toBe("341K monthly audience");
    expect(page!.topSongsPlaylistBrowseId).toBe("VLOLAK5uy_sample_top_songs");
    expect(page!.releases).toEqual([
      {
        title: "Latest Single",
        playlistId: "OLAK5uy_latest_single",
        year: 2026,
        subtitle: "Single • 2026",
      },
    ]);
    expect(page!.relatedArtists).toEqual([
      {
        name: "Related Creator",
        browseId: "UC9999999999999999999999",
        artworkUrl: "https://yt3.googleusercontent.com/rel-img=w544-h544",
        subtitle: "242K monthly audience",
      },
    ]);

    const playlistBrowse = {
      contents: {
        twoColumnBrowseResultsRenderer: {
          secondaryContents: {
            sectionListRenderer: {
              contents: [
                {
                  musicPlaylistShelfRenderer: {
                    contents: [
                      {
                        musicResponsiveListItemRenderer: {
                          playlistItemData: { videoId: "5jbjN0Ai9X4" },
                          flexColumns: [
                            {
                              musicResponsiveListItemFlexColumnRenderer: {
                                text: { runs: [{ text: "Top Track One" }] },
                              },
                            },
                            {
                              musicResponsiveListItemFlexColumnRenderer: {
                                text: { runs: [{ text: "Sample Artist" }] },
                              },
                            },
                            {
                              musicResponsiveListItemFlexColumnRenderer: {
                                text: { runs: [{ text: "15M plays" }] },
                              },
                            },
                          ],
                          fixedColumns: [
                            {
                              musicResponsiveListItemFixedColumnRenderer: {
                                text: { runs: [{ text: "3:18" }] },
                              },
                            },
                          ],
                          thumbnail: {
                            musicThumbnailRenderer: {
                              thumbnail: {
                                thumbnails: [
                                  { url: "https://yt3.googleusercontent.com/track-art=w120-h120-l90-rj" },
                                ],
                              },
                            },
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

    const tracks = extractYtmPlaylistTracks(playlistBrowse, "Sample Artist");
    expect(tracks.length).toBe(1);
    expect(tracks[0].identifier).toBe("5jbjN0Ai9X4");
    expect(tracks[0].title).toBe("Top Track One");
    expect(tracks[0].author).toBe("Sample Artist");
    expect(tracks[0].duration).toBe(198_000);
    expect(tracks[0].viewCount).toBe(15_000_000);
    expect(tracks[0].sourceName).toBe("youtubemusic");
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

  test("pickTracksToPreload selects up to 2 upcoming unresolved tracks and handles Queue Loop wrap-around", () => {
    const noopResolve = async () => {};
    const resolved = { encoded: "QAAAjQIA...", resolve: noopResolve };
    const u1 = { encoded: "", resolve: noopResolve };
    const u2 = { encoded: undefined, resolve: noopResolve };
    const u3 = { encoded: "", resolve: noopResolve };
    const autoplay = { encoded: "", resolve: noopResolve, userData: { isAutoplay: 1 } };
    const prevRecent = { encoded: "", resolve: noopResolve };
    const prevOldest = { encoded: "", resolve: noopResolve };

    // Normal mode: inspects first 2 upcoming tracks, skips already-encoded track
    expect(pickTracksToPreload([resolved, u1, u2], [])).toEqual([u1]);
    expect(pickTracksToPreload([u1, u2, u3], [])).toEqual([u1, u2]);

    // Skips tracks already attempted
    const attempted = new WeakSet<object>([u1]);
    expect(pickTracksToPreload([u1, u2, u3], [], { alreadyAttempted: attempted })).toEqual([u2]);

    // Queue Loop mode: ignores Autoplay and includes wrap-around oldest track in previous
    const loopCandidates = pickTracksToPreload([autoplay, u1], [prevRecent, prevOldest], {
      repeatMode: "queue",
      isAutoplay: (t) => (t.userData as { isAutoplay?: number } | undefined)?.isAutoplay === 1,
    });
    expect(loopCandidates).toEqual([u1, prevOldest]);
  });

  test("shuffleManualQueue shuffles only manual tracks and preserves autoplay tail", () => {
    const m1 = { id: "m1", isAuto: false };
    const m2 = { id: "m2", isAuto: false };
    const m3 = { id: "m3", isAuto: false };
    const a1 = { id: "a1", isAuto: true };
    const a2 = { id: "a2", isAuto: true };

    const result = shuffleManualQueue([m1, m2, m3, a1, a2], (t) => t.isAuto, () => 0);
    expect(result.manual.length).toBe(3);
    expect(result.autoplay).toEqual([a1, a2]);
    expect(result.combined.slice(-2)).toEqual([a1, a2]);
    expect(result.combined.slice(0, 3).map((t) => t.id).sort()).toEqual(["m1", "m2", "m3"]);
  });

  test("shouldUseTrackChannelForArtist rejects label channels when trackAuthor is omitted", () => {
    expect(
      shouldUseTrackChannelForArtist({
        requestedArtist: "IU",
        channelAuthorName: "1theK",
        channelUrl: "https://www.youtube.com/@1theK",
      })
    ).toBe(false);
    expect(
      shouldUseTrackChannelForArtist({
        requestedArtist: "IU",
        channelAuthorName: "IU Official",
        channelUrl: "https://www.youtube.com/@dlwlrma",
      })
    ).toBe(false);
    expect(
      shouldUseTrackChannelForArtist({
        requestedArtist: "IU",
        channelAuthorName: "IU - Topic",
        channelUrl: "https://www.youtube.com/channel/UC3SyT4_WLHzN7JmHQwKQZww",
      })
    ).toBe(true);
  });

  test("pickTracksForAudioPreload filters resolved YouTube/YTM tracks by duration, stream, and cache state", () => {
    const valid = {
      encoded: "ENC_VALID",
      info: { identifier: "dQw4w9WgXcQ", uri: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", duration: 180_000, isStream: false },
      userData: {},
    };
    const stream = {
      encoded: "ENC_STREAM",
      info: { identifier: "JM9u4nsGLSs", uri: "https://www.youtube.com/watch?v=JM9u4nsGLSs", duration: 180_000, isStream: true },
      userData: {},
    };
    const tooLong = {
      encoded: "ENC_LONG",
      info: { identifier: "BOokFwrmri4", uri: "https://www.youtube.com/watch?v=BOokFwrmri4", duration: 25 * 60_000, isStream: false },
      userData: {},
    };
    const alreadyCached = {
      encoded: "ENC_HTTP",
      info: { identifier: "5jbjN0Ai9X4", uri: "https://music.youtube.com/watch?v=5jbjN0Ai9X4", duration: 180_000, isStream: false },
      userData: { audioCacheKey: "5jbjN0Ai9X4", originalEncoded: "ORIG" },
    };
    const nonYt = {
      encoded: "ENC_SC",
      info: { identifier: "sc-123456789", uri: "https://soundcloud.com/a/b", duration: 180_000, isStream: false },
      userData: {},
    };
    const wrapOldest = {
      encoded: "ENC_WRAP",
      info: { identifier: "abcDEF12345", uri: "https://www.youtube.com/watch?v=abcDEF12345", duration: 120_000, isStream: false },
      userData: {},
    };

    expect(
      pickTracksForAudioPreload([valid, stream], [], { maxDurationMs: 15 * 60_000 })
    ).toEqual([valid]);

    expect(
      pickTracksForAudioPreload([tooLong, alreadyCached, nonYt], [], { maxDurationMs: 15 * 60_000 })
    ).toEqual([]);

    expect(
      pickTracksForAudioPreload([], [wrapOldest], {
        repeatMode: "queue",
        maxDurationMs: 15 * 60_000,
      })
    ).toEqual([wrapOldest]);
  });
});
