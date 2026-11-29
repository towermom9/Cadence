import { describe, expect, test } from "bun:test";
import { getZonedDateTime, isValidTimeZone, normalizeTimeZone } from "../shared/timezone";
import { formatListeningHours, renderWrappedCardPng } from "../server/wrapped";

describe("shared/timezone", () => {
  test("validates and normalizes IANA timezones with safe fallback", () => {
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Asia/Tokyo")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(normalizeTimeZone("Mars/Olympus", "UTC")).toBe("UTC");
    expect(normalizeTimeZone("Europe/London", "UTC")).toBe("Europe/London");
  });

  test("formats zoned date, time, and previous month key accurately", () => {
    const sample = new Date(Date.UTC(2026, 0, 1, 9, 30, 0)); // Jan 1, 2026 09:30 UTC
    const zoned = getZonedDateTime(sample, "UTC");
    expect(zoned.year).toBe(2026);
    expect(zoned.month).toBe(1);
    expect(zoned.day).toBe(1);
    expect(zoned.hour).toBe(9);
    expect(zoned.monthKey).toBe("2026-01");
    expect(zoned.prevMonthKey).toBe("2025-12");
  });
});

describe("server/wrapped PNG card renderer", () => {
  test("renders a valid PNG buffer for populated and empty listening stats", () => {
    expect(formatListeningHours(90 * 60_000)).toBe("1h 30m");
    expect(formatListeningHours(45 * 60_000)).toBe("45m");

    const png = renderWrappedCardPng({
      scope: "guild",
      period: "month",
      periodLabel: "November 2026",
      timezone: "Asia/Jakarta",
      title: "Cadence Lounge Wrapped",
      subtitle: "November 2026 · Asia/Jakarta",
      totalPlays: 142,
      totalDurationMs: 28_500_000,
      uniqueTracks: 64,
      uniqueArtists: 29,
      activeDays: 18,
      peakHour: 21,
      topTracks: [
        {
          title: "Nightcall",
          author: "Kavinsky",
          identifier: "MV_3Dpw-BRY",
          artworkUrl: null,
          sourceName: "youtube",
          plays: 19,
          durationMs: 4_800_000,
        },
      ],
      topArtists: [{ name: "Kavinsky", plays: 19, durationMs: 4_800_000 }],
      topListeners: [
        { userId: "1", username: "Alice", avatarUrl: null, plays: 54, durationMs: 11_000_000 },
      ],
    });

    // Verify standard 8-byte PNG signature
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.includes(Buffer.from("IHDR", "ascii"))).toBe(true);
    expect(png.includes(Buffer.from("IDAT", "ascii"))).toBe(true);
    expect(png.includes(Buffer.from("IEND", "ascii"))).toBe(true);
    expect(png.length).toBeGreaterThan(2000);

    const emptyPng = renderWrappedCardPng({
      scope: "user",
      period: "month",
      periodLabel: "November 2026",
      timezone: "UTC",
      title: "Empty Wrapped",
      subtitle: "November 2026 · UTC",
      totalPlays: 0,
      totalDurationMs: 0,
      uniqueTracks: 0,
      uniqueArtists: 0,
      activeDays: 0,
      peakHour: null,
      topTracks: [],
      topArtists: [],
      topListeners: [],
    });
    expect(emptyPng.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  });
});
