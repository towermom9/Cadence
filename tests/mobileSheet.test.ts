import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MOBILE_ART_BASE_RADIUS,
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
    expect(compact.artBaseSize).toBe(Math.max(375, compact.halfY) + MOBILE_ART_BASE_RADIUS * 2);

    const compactVol = computeMobileSheetBounds(667, true, 375);
    expect(compactVol.halfY).toBeGreaterThanOrEqual(compact.halfY);
    expect(compactVol.halfY).toBeLessThan(compactVol.collapsedY - 180);

    const tall = computeMobileSheetBounds(852, false, 393);
    expect(tall.rootWidth).toBe(393);
    expect(tall.fullY).toBe(68);
    expect(tall.collapsedY).toBe(852 - MOBILE_SHEET_PEEK_H);
    expect(tall.halfY).toBe(Math.round(852 * 0.5));
    expect(tall.artBaseSize).toBe(Math.max(393, tall.halfY) + MOBILE_ART_BASE_RADIUS * 2);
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

  test("morphs single artwork purely via GPU transform + opacity handoff across collapsed -> half -> full", () => {
    const bounds = computeMobileSheetBounds(852, false, 393);
    const base = bounds.artBaseSize;

    const artBox = (m: ReturnType<typeof computeMobileSheetMetrics>) => ({
      left: m.artX,
      top: m.artY,
      w: base * m.artScale,
      h: base * m.artScale,
    });

    const collapsed = computeMobileSheetMetrics(bounds.collapsedY, bounds);
    const cBox = artBox(collapsed);
    expect(cBox.w).toBeCloseTo(cBox.h, 4);
    expect(cBox.left).toBeCloseTo((393 - cBox.w) / 2, 4);
    expect(collapsed.artOpacity).toBe(1);
    expect(collapsed.miniArtOpacity).toBe(0);
    expect(collapsed.scrimOpacity).toBe(0);
    expect(collapsed.heroUiOpacity).toBe(1);
    expect(collapsed.miniBarOpacity).toBe(0);

    const half = computeMobileSheetMetrics(bounds.halfY, bounds);
    const hBox = artBox(half);
    // Oversized by MOBILE_ART_BASE_RADIUS on top & sides so rounded corners stay off-screen
    expect(hBox.left).toBeCloseTo((393 - base) / 2, 4);
    expect(hBox.top).toBe(-MOBILE_ART_BASE_RADIUS);
    expect(hBox.w).toBeGreaterThanOrEqual(393 + MOBILE_ART_BASE_RADIUS * 2);
    expect(hBox.h).toBeGreaterThanOrEqual(bounds.halfY + MOBILE_ART_BASE_RADIUS * 2);
    expect(half.artOpacity).toBe(1);
    expect(half.miniArtOpacity).toBe(0);
    expect(half.scrimOpacity).toBe(1);
    expect(half.heroUiOpacity).toBe(1);
    expect(half.miniBarOpacity).toBe(0);

    const full = computeMobileSheetMetrics(bounds.fullY, bounds);
    const fBox = artBox(full);
    expect(fBox.left).toBeCloseTo(16, 4);
    expect(fBox.top).toBeCloseTo(12, 4);
    expect(fBox.w).toBeCloseTo(44, 4);
    expect(fBox.h).toBeCloseTo(44, 4);
    expect(full.artOpacity).toBe(0);
    expect(full.miniArtOpacity).toBe(1);
    expect(full.scrimOpacity).toBe(0);
    expect(full.heroUiOpacity).toBe(0);
    expect(full.miniBarOpacity).toBe(1);

    // Ensure collapsed -> half never overlaps controls/sheet and full stays inside mini-bar
    expect(cBox.top + cBox.h).toBeLessThanOrEqual(collapsed.controlsBottomY);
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

  test("computes snappy bounded snap duration between 140ms and 210ms", () => {
    expect(computeSnapDurationMs(0, 0)).toBe(150);
    expect(computeSnapDurationMs(350, 0)).toBe(210);
    expect(computeSnapDurationMs(120, 2.0)).toBe(140);
  });
});

const REPO_ROOT = join(import.meta.dir, "..");

describe("DESIGN.md and mobile sheet/layout regressions", () => {
  test("DESIGN.md documents Desktop, Web, and Mobile sections including MobilePopupSheet", () => {
    const designPath = join(REPO_ROOT, "DESIGN.md");
    expect(existsSync(designPath)).toBe(true);

    const content = readFileSync(designPath, "utf8");
    expect(content).toMatch(/^#{1,6}\s+.*Desktop/im);
    expect(content).toMatch(/^#{1,6}\s+.*Web/im);
    expect(content).toMatch(/^#{1,6}\s+.*Mobile/im);
    expect(content).toContain("MobilePopupSheet");
  });

  test("MobilePopupSheet uses native <dialog> with showModal, closedby, and closedBy fallback", () => {
    const sheetPath = join(REPO_ROOT, "web", "src", "components", "MobilePopupSheet.tsx");
    expect(existsSync(sheetPath)).toBe(true);

    const content = readFileSync(sheetPath, "utf8");
    expect(content).toContain("<dialog");
    expect(content).toContain("showModal");
    expect(content).toContain("closedby");
    expect(content).toContain("closedBy");
  });

  test("LibraryView tab strip scrolls horizontally with MobilePopupSheet and App <main> clips X overflow", () => {
    const libraryContent = readFileSync(
      join(REPO_ROOT, "web", "src", "components", "LibraryView.tsx"),
      "utf8"
    );
    expect(libraryContent).toContain("overflow-x-auto");
    expect(libraryContent).toContain("MobilePopupSheet");

    const appContent = readFileSync(join(REPO_ROOT, "web", "src", "App.tsx"), "utf8");
    expect(appContent).toMatch(/<main\b[^>]*overflow-x-hidden/s);
  });

  test("index.css styles dialog:modal with overscroll-behavior: contain and avoids body overflow: hidden locking", () => {
    const cssContent = readFileSync(join(REPO_ROOT, "web", "src", "index.css"), "utf8");
    expect(cssContent).toContain("dialog:modal");
    expect(cssContent).toContain("overscroll-behavior: contain");
    expect(cssContent).not.toMatch(/(?:^|[\s,}])body\s*\{[^}]*overflow\s*:\s*hidden/i);
  });

  test("Sidebar removes MobileMenuButton and mobileOpen drawer on mobile", () => {
    const sidebarContent = readFileSync(
      join(REPO_ROOT, "web", "src", "components", "Sidebar.tsx"),
      "utf8"
    );
    expect(sidebarContent).not.toContain("MobileMenuButton");
    expect(sidebarContent).not.toContain("mobileOpen");
  });

  test("TopBar renders CadenceBanner logo and fullscreen mobileSearchOpen overlay without MobileMenuButton", () => {
    const topBarContent = readFileSync(
      join(REPO_ROOT, "web", "src", "components", "TopBar.tsx"),
      "utf8"
    );
    expect(topBarContent).toContain("CadenceBanner");
    expect(topBarContent).toContain("mobileSearchOpen");
    expect(topBarContent).not.toContain("MobileMenuButton");
  });

  test("App uses 3-tab YTM mobile bottom navigation without settings and wires mobileSearchOpen", () => {
    const appContent = readFileSync(join(REPO_ROOT, "web", "src", "App.tsx"), "utf8");
    expect(appContent).toContain("mobileSearchOpen");
    expect(appContent).not.toContain("mobileMenuOpen");

    const navStart = appContent.indexOf("function MobileBottomNav");
    expect(navStart).toBeGreaterThan(-1);
    const navEnd = appContent.indexOf("</nav>", navStart);
    expect(navEnd).toBeGreaterThan(navStart);
    const navSection = appContent.slice(navStart, navEnd + 6);
    expect(navSection).toContain('"home"');
    expect(navSection).toContain('"explore"');
    expect(navSection).toContain('"library"');
    expect(navSection).not.toContain('"settings"');
  });

  test("AppFooter hides on mobile viewports with hidden and lg:block", () => {
    const footerContent = readFileSync(
      join(REPO_ROOT, "web", "src", "components", "AppFooter.tsx"),
      "utf8"
    );
    const footerTagMatch = footerContent.match(/<footer\b[^>]*>/s);
    expect(footerTagMatch).not.toBeNull();
    expect(footerTagMatch![0]).toMatch(/\bhidden\b/);
    expect(footerTagMatch![0]).toMatch(/\blg:block\b/);
  });

  test("HomeView renders mobile Speed Dial grid-cols-3 and 4-row Quick Picks grid-rows-4", () => {
    const homeContent = readFileSync(
      join(REPO_ROOT, "web", "src", "components", "HomeView.tsx"),
      "utf8"
    );
    expect(homeContent).toContain("grid-cols-3");
    expect(homeContent).toContain("grid-rows-4");
  });

  test("LibraryView supports mobile list/grid view toggle and floating + New MobilePopupSheet", () => {
    const libraryContent = readFileSync(
      join(REPO_ROOT, "web", "src", "components", "LibraryView.tsx"),
      "utf8"
    );
    expect(libraryContent).toContain("cadence:libraryViewMode");
    expect(libraryContent).toContain("MobilePopupSheet");
    expect(libraryContent).toMatch(/\bfixed\b/);
    expect(libraryContent).toMatch(/New|newPlaylist/i);
  });
});
