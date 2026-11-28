import { describe, expect, test } from "bun:test";
import {
  MOBILE_SHEET_FULL_Y,
  MOBILE_SHEET_PEEK_H,
  computeMobileSheetBounds,
  computeMobileSheetMetrics,
  computeSnapDurationMs,
  resolveMobileSheetSnap,
} from "../web/src/utils/mobileSheet";

describe("web/src/utils/mobileSheet 3-state sheet geometry", () => {
  test("computes safe non-overlapping bounds for compact and tall viewports", () => {
    const compact = computeMobileSheetBounds(667, false, 375);
    expect(compact.rootWidth).toBe(375);
    expect(compact.rootHeight).toBe(667);
    expect(compact.fullY).toBe(MOBILE_SHEET_FULL_Y);
    expect(compact.collapsedY).toBe(667 - MOBILE_SHEET_PEEK_H);
    expect(compact.halfY).toBeGreaterThanOrEqual(292);
    expect(compact.halfY).toBeLessThan(compact.collapsedY - 180);
    expect(compact.artBaseSize).toBe(Math.max(375, compact.halfY));

    const compactVol = computeMobileSheetBounds(667, true, 375);
    expect(compactVol.halfY).toBeGreaterThanOrEqual(compact.halfY);
    expect(compactVol.halfY).toBeLessThan(compactVol.collapsedY - 180);

    const tall = computeMobileSheetBounds(852, false, 393);
    expect(tall.rootWidth).toBe(393);
    expect(tall.fullY).toBe(68);
    expect(tall.collapsedY).toBe(852 - MOBILE_SHEET_PEEK_H);
    expect(tall.halfY).toBe(Math.round(852 * 0.5));
    expect(tall.artBaseSize).toBe(Math.max(393, tall.halfY));
  });

  test("keeps controls welded 4px above the sheet and transforms pills/title via GPU vars", () => {
    const bounds = computeMobileSheetBounds(800, false, 390);

    const atCollapsed = computeMobileSheetMetrics(bounds.collapsedY, bounds);
    expect(atCollapsed.pHalf).toBe(0);
    expect(atCollapsed.pFull).toBe(0);
    expect(atCollapsed.controlsBottomY).toBe(bounds.collapsedY - 4);
    expect(atCollapsed.pillsOpacity).toBe(1);
    expect(atCollapsed.pillsScale).toBe(1);
    expect(atCollapsed.titleDropY).toBe(0);

    const midCollapsedHalf = Math.round((bounds.collapsedY + bounds.halfY) / 2);
    const atMid = computeMobileSheetMetrics(midCollapsedHalf, bounds);
    expect(atMid.pHalf).toBeCloseTo(0.5, 2);
    expect(atMid.pFull).toBe(0);
    expect(atMid.controlsBottomY).toBe(midCollapsedHalf - 4);
    expect(atMid.titleDropY).toBeCloseTo(22, 1);

    const atHalf = computeMobileSheetMetrics(bounds.halfY, bounds);
    expect(atHalf.pHalf).toBe(1);
    expect(atHalf.pFull).toBe(0);
    expect(atHalf.controlsBottomY).toBe(bounds.halfY - 4);
    expect(atHalf.pillsOpacity).toBe(0);
    expect(atHalf.pillsScale).toBe(0.94);
    expect(atHalf.titleDropY).toBe(44);
  });

  test("morphs single artwork purely via GPU scale + clip-path across collapsed -> half -> full", () => {
    const bounds = computeMobileSheetBounds(852, false, 393);
    const base = bounds.artBaseSize;

    const visibleRect = (m: ReturnType<typeof computeMobileSheetMetrics>) => ({
      left: m.artX + m.artClipX * m.artScale,
      top: m.artY,
      w: (base - 2 * m.artClipX) * m.artScale,
      h: (base - m.artClipB) * m.artScale,
      r: m.artClipR * m.artScale,
    });

    const collapsed = computeMobileSheetMetrics(bounds.collapsedY, bounds);
    const cRect = visibleRect(collapsed);
    expect(cRect.w).toBeCloseTo(cRect.h, 4);
    expect(cRect.left).toBeCloseTo((393 - cRect.w) / 2, 4);
    expect(cRect.r).toBeCloseTo(16, 4);
    expect(collapsed.scrimOpacity).toBe(0);
    expect(collapsed.heroUiOpacity).toBe(1);
    expect(collapsed.miniBarOpacity).toBe(0);

    const half = computeMobileSheetMetrics(bounds.halfY, bounds);
    const hRect = visibleRect(half);
    expect(hRect.left).toBeCloseTo(0, 4);
    expect(hRect.top).toBeCloseTo(0, 4);
    expect(hRect.w).toBeCloseTo(393, 4);
    expect(hRect.h).toBeCloseTo(bounds.halfY, 4);
    expect(hRect.r).toBeCloseTo(0, 4);
    expect(half.scrimOpacity).toBe(1);
    expect(half.heroUiOpacity).toBe(1);
    expect(half.miniBarOpacity).toBe(0);

    const full = computeMobileSheetMetrics(bounds.fullY, bounds);
    const fRect = visibleRect(full);
    expect(fRect.left).toBeCloseTo(16, 4);
    expect(fRect.top).toBeCloseTo(12, 4);
    expect(fRect.w).toBeCloseTo(44, 4);
    expect(fRect.h).toBeCloseTo(44, 4);
    expect(fRect.r).toBeCloseTo(8, 4);
    expect(full.scrimOpacity).toBe(0);
    expect(full.heroUiOpacity).toBe(0);
    expect(full.miniBarOpacity).toBe(1);

    // Ensure visible bottom never crosses sheetY across 11 sample points
    for (let i = 0; i <= 10; i++) {
      const y = bounds.collapsedY - ((bounds.collapsedY - bounds.fullY) * i) / 10;
      const m = computeMobileSheetMetrics(y, bounds);
      const r = visibleRect(m);
      expect(r.top + r.h).toBeLessThanOrEqual(m.sheetY + 0.05);
    }
  });

  test("resolves predictable half vs full snap thresholds without oversensitive jumps", () => {
    const bounds = computeMobileSheetBounds(852, false, 393);

    // Small < 36px bump stays collapsed
    expect(resolveMobileSheetSnap("collapsed", bounds.collapsedY - 30, -30, -0.2, bounds)).toBe(
      "collapsed"
    );

    // Normal upward drag or moderate flick from collapsed ALWAYS lands on half (never shoots to full)
    expect(resolveMobileSheetSnap("collapsed", bounds.collapsedY - 90, -90, -0.8, bounds)).toBe(
      "half"
    );
    expect(resolveMobileSheetSnap("collapsed", bounds.halfY + 10, -350, -0.1, bounds)).toBe(
      "half"
    );

    // Only dragging past (fullY + halfY)/2 OR strong long flick goes straight to full
    const pastMidFull = Math.round((bounds.fullY + bounds.halfY) / 2) - 5;
    expect(resolveMobileSheetSnap("collapsed", pastMidFull, pastMidFull - bounds.collapsedY, -0.1, bounds)).toBe(
      "full"
    );
    expect(resolveMobileSheetSnap("collapsed", bounds.collapsedY - 160, -160, -1.9, bounds)).toBe(
      "full"
    );

    // From half: small nudge stays half; drag/flick up -> full; drag/flick down -> collapsed
    expect(resolveMobileSheetSnap("half", bounds.halfY - 24, -24, -0.15, bounds)).toBe("half");
    expect(resolveMobileSheetSnap("half", bounds.halfY - 90, -90, -0.7, bounds)).toBe("full");
    expect(resolveMobileSheetSnap("half", bounds.halfY + 95, 95, 0.7, bounds)).toBe("collapsed");

    // From full: normal downward drag -> half; dragging past midpoint -> collapsed
    expect(resolveMobileSheetSnap("full", bounds.fullY + 110, 110, 0.75, bounds)).toBe("half");
    const pastMidCollapsed = Math.round((bounds.halfY + bounds.collapsedY) / 2) + 5;
    expect(resolveMobileSheetSnap("full", pastMidCollapsed, pastMidCollapsed - bounds.fullY, 0.1, bounds)).toBe(
      "collapsed"
    );
    expect(resolveMobileSheetSnap("full", bounds.fullY + 160, 160, 1.9, bounds)).toBe("collapsed");
  });

  test("computes snappy bounded snap duration between 155ms and 245ms", () => {
    expect(computeSnapDurationMs(0, 0)).toBe(170);
    expect(computeSnapDurationMs(350, 0)).toBe(245);
    expect(computeSnapDurationMs(120, 2.0)).toBe(155);
  });
});
