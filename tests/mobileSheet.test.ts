import { describe, expect, test } from "bun:test";
import {
  MOBILE_SHEET_FULL_Y,
  MOBILE_SHEET_PEEK_H,
  computeMobileSheetBounds,
  computeMobileSheetMetrics,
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

    const compactVol = computeMobileSheetBounds(667, true, 375);
    expect(compactVol.halfY).toBeGreaterThanOrEqual(compact.halfY);
    expect(compactVol.halfY).toBeLessThan(compactVol.collapsedY - 180);

    const tall = computeMobileSheetBounds(852, false, 393);
    expect(tall.rootWidth).toBe(393);
    expect(tall.fullY).toBe(68);
    expect(tall.collapsedY).toBe(852 - MOBILE_SHEET_PEEK_H);
    expect(tall.halfY).toBe(Math.round(852 * 0.5));
  });

  test("keeps controls welded 4px above the sheet throughout collapsed <-> half", () => {
    const bounds = computeMobileSheetBounds(800, false, 390);

    const atCollapsed = computeMobileSheetMetrics(bounds.collapsedY, bounds);
    expect(atCollapsed.pHalf).toBe(0);
    expect(atCollapsed.pFull).toBe(0);
    expect(atCollapsed.controlsBottomY).toBe(bounds.collapsedY - 4);
    expect(atCollapsed.pillsOpacity).toBe(1);
    expect(atCollapsed.pillsMaxH).toBe(44);
    expect(atCollapsed.pillsMt).toBe(12);

    const midCollapsedHalf = Math.round((bounds.collapsedY + bounds.halfY) / 2);
    const atMid = computeMobileSheetMetrics(midCollapsedHalf, bounds);
    expect(atMid.pHalf).toBeCloseTo(0.5, 2);
    expect(atMid.pFull).toBe(0);
    expect(atMid.controlsBottomY).toBe(midCollapsedHalf - 4);

    const atHalf = computeMobileSheetMetrics(bounds.halfY, bounds);
    expect(atHalf.pHalf).toBe(1);
    expect(atHalf.pFull).toBe(0);
    expect(atHalf.controlsBottomY).toBe(bounds.halfY - 4);
    expect(atHalf.pillsOpacity).toBe(0);
    expect(atHalf.pillsMaxH).toBe(0);
    expect(atHalf.pillsMt).toBe(0);
  });

  test("morphs single artwork smoothly across collapsed -> half -> full without overlapping sheet", () => {
    const bounds = computeMobileSheetBounds(852, false, 393);

    const collapsed = computeMobileSheetMetrics(bounds.collapsedY, bounds);
    expect(collapsed.artW).toBe(collapsed.artH);
    expect(collapsed.artX).toBeCloseTo((393 - collapsed.artW) / 2, 5);
    expect(collapsed.artR).toBe(16);
    expect(collapsed.scrimOpacity).toBe(0);
    expect(collapsed.heroUiOpacity).toBe(1);
    expect(collapsed.miniBarOpacity).toBe(0);

    const half = computeMobileSheetMetrics(bounds.halfY, bounds);
    expect(half.artX).toBe(0);
    expect(half.artY).toBe(0);
    expect(half.artW).toBe(393);
    expect(half.artH).toBe(bounds.halfY);
    expect(half.artR).toBe(0);
    expect(half.scrimOpacity).toBe(1);
    expect(half.heroUiOpacity).toBe(1);
    expect(half.miniBarOpacity).toBe(0);

    const full = computeMobileSheetMetrics(bounds.fullY, bounds);
    expect(full.artX).toBe(16);
    expect(full.artY).toBe(12);
    expect(full.artW).toBe(44);
    expect(full.artH).toBe(44);
    expect(full.artR).toBe(8);
    expect(full.scrimOpacity).toBe(0);
    expect(full.heroUiOpacity).toBe(0);
    expect(full.miniBarOpacity).toBe(1);

    // Check artY + artH <= sheetY across 11 sample points across collapsed -> half -> full
    for (let i = 0; i <= 10; i++) {
      const y = bounds.collapsedY - ((bounds.collapsedY - bounds.fullY) * i) / 10;
      const m = computeMobileSheetMetrics(y, bounds);
      expect(m.artY + m.artH).toBeLessThanOrEqual(m.sheetY + 0.001);
    }
  });

  test("crossfades hero UI and mini-bar cleanly without overlapping opaque states and clamps out of bounds", () => {
    const bounds = computeMobileSheetBounds(800, false, 390);

    for (let i = 0; i <= 10; i++) {
      const y = bounds.halfY - ((bounds.halfY - bounds.fullY) * i) / 10;
      const m = computeMobileSheetMetrics(y, bounds);
      expect(m.heroUiOpacity + m.miniBarOpacity).toBeLessThanOrEqual(1.25);
      expect(m.controlsBottomY).toBeLessThanOrEqual(bounds.halfY - 4);
    }

    const overDragged = computeMobileSheetMetrics(-40, bounds);
    expect(overDragged.sheetY).toBe(bounds.fullY);
    expect(overDragged.pFull).toBe(1);
    expect(overDragged.artW).toBe(44);
  });
});
