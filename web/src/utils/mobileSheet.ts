import type { MobileSheetState } from "./navigation";

export const MOBILE_SHEET_FULL_Y = 68;
export const MOBILE_SHEET_PEEK_H = 64;

export interface MobileSheetBounds {
  rootWidth: number;
  rootHeight: number;
  fullY: number;
  halfY: number;
  collapsedY: number;
  artBaseSize: number;
  volumeOpen: boolean;
}

export interface MobileSheetMetrics {
  sheetY: number;
  controlsBottomY: number;
  pHalf: number;
  pFull: number;
  artX: number;
  artY: number;
  artScale: number;
  artClipX: number;
  artClipB: number;
  artClipR: number;
  scrimOpacity: number;
  heroUiOpacity: number;
  heroUiOffsetY: number;
  miniBarOpacity: number;
  pillsOpacity: number;
  pillsScale: number;
  titleDropY: number;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function computeMobileSheetBounds(
  rootHeight: number,
  volumeOpen: boolean,
  rootWidth = 390
): MobileSheetBounds {
  const safeWidth = Math.max(
    300,
    Math.round(Number.isFinite(rootWidth) && rootWidth > 0 ? rootWidth : 390)
  );
  const safeHeight = Math.max(
    480,
    Math.round(Number.isFinite(rootHeight) && rootHeight > 0 ? rootHeight : 780)
  );
  const fullY = MOBILE_SHEET_FULL_Y;
  const collapsedY = Math.max(fullY + 260, safeHeight - MOBILE_SHEET_PEEK_H);
  const minHalf = Math.min(collapsedY - 180, volumeOpen ? 340 : 292);
  const maxHalf = Math.max(minHalf, Math.min(440, collapsedY - 210));
  const halfY = Math.max(minHalf, Math.min(maxHalf, Math.round(safeHeight * 0.5)));
  const artBaseSize = Math.max(safeWidth, halfY);

  return {
    rootWidth: safeWidth,
    rootHeight: safeHeight,
    fullY,
    halfY,
    collapsedY,
    artBaseSize,
    volumeOpen,
  };
}

export function computeMobileSheetMetrics(
  sheetY: number,
  bounds: MobileSheetBounds
): MobileSheetMetrics {
  const rawY = Number.isFinite(sheetY) ? sheetY : bounds.collapsedY;
  const clampedY = Math.max(bounds.fullY, Math.min(bounds.collapsedY, rawY));
  const pHalf = clamp01(
    (bounds.collapsedY - clampedY) / Math.max(1, bounds.collapsedY - bounds.halfY)
  );
  const pFull = clamp01(
    (bounds.halfY - clampedY) / Math.max(1, bounds.halfY - bounds.fullY)
  );

  // Collapsed square artwork rect guaranteed above controls
  const topMargin = 56;
  const collapsedControlsH = bounds.volumeOpen ? 268 : 220;
  const availH = Math.max(140, bounds.collapsedY - 4 - collapsedControlsH - topMargin - 16);
  const cArtSize = Math.max(140, Math.min(bounds.rootWidth - 40, availH, 340));
  const cArtX = (bounds.rootWidth - cArtSize) / 2;
  const cArtY = topMargin + Math.max(0, (availH - cArtSize) / 2);

  const base = bounds.artBaseSize;
  const cScale = cArtSize / base;
  const hScale = 1;
  const hTx = (bounds.rootWidth - base) / 2;
  const hTy = 0;
  const hClipX = Math.max(0, (base - bounds.rootWidth) / 2);
  const hClipB = Math.max(0, base - bounds.halfY);
  const fScale = 44 / base;
  const fTx = 16;
  const fTy = 12;

  let artScale: number;
  let artX: number;
  let artY: number;
  let artClipX: number;
  let artClipB: number;
  let artClipR: number;

  if (pFull <= 0) {
    artScale = lerp(cScale, hScale, pHalf);
    artX = lerp(cArtX, hTx, pHalf);
    artY = lerp(cArtY, hTy, pHalf);
    artClipX = lerp(0, hClipX, pHalf);
    artClipB = lerp(0, hClipB, pHalf);
    artClipR = lerp(16, 0, pHalf) / Math.max(0.05, artScale);
  } else {
    artScale = lerp(hScale, fScale, pFull);
    artX = lerp(hTx, fTx, pFull);
    artY = lerp(hTy, fTy, pFull);
    artClipX = lerp(hClipX, 0, pFull);
    const rawClipB = lerp(hClipB, 0, pFull);
    const minClipBForSheet = Math.max(0, base - (clampedY - artY) / Math.max(0.05, artScale));
    artClipB = Math.max(rawClipB, minClipBForSheet);
    artClipR = lerp(0, 8, pFull) / Math.max(0.05, artScale);
  }

  const controlsBottomY =
    pFull <= 0
      ? clampedY - 4
      : bounds.halfY - 4 - pFull * Math.min(120, (bounds.halfY - bounds.fullY) * 0.45);

  const scrimOpacity = pHalf * clamp01(1 - pFull * 1.5);
  const heroUiOpacity = clamp01(1 - pFull * 1.6);
  const heroUiOffsetY = -pFull * 20;
  const miniBarOpacity = clamp01((pFull - 0.35) / 0.65);
  const pillsOpacity = clamp01(1 - pHalf * 1.85);
  const pillsScale = 0.94 + 0.06 * pillsOpacity;
  const titleDropY = pHalf * 44;

  return {
    sheetY: clampedY,
    controlsBottomY,
    pHalf,
    pFull,
    artX,
    artY,
    artScale,
    artClipX,
    artClipB,
    artClipR,
    scrimOpacity,
    heroUiOpacity,
    heroUiOffsetY,
    miniBarOpacity,
    pillsOpacity,
    pillsScale,
    titleDropY,
  };
}

export function resolveMobileSheetSnap(
  currentState: MobileSheetState,
  endOffset: number,
  dy: number,
  vy: number,
  bounds: MobileSheetBounds
): MobileSheetState {
  const halfStepUp = Math.max(56, (bounds.collapsedY - bounds.halfY) * 0.22);
  const halfStepDown = Math.max(56, (bounds.halfY - bounds.fullY) * 0.22);
  const flickUp = vy < -0.55 && dy < -36;
  const flickDown = vy > 0.55 && dy > 36;

  if (currentState === "collapsed") {
    if (
      endOffset <= (bounds.fullY + bounds.halfY) / 2 ||
      (vy < -1.65 && dy < -140)
    ) {
      return "full";
    }
    if (dy <= -halfStepUp || flickUp) {
      return "half";
    }
    return "collapsed";
  }

  if (currentState === "half") {
    if (dy <= -halfStepDown || flickUp) {
      return "full";
    }
    if (dy >= halfStepUp || flickDown) {
      return "collapsed";
    }
    return "half";
  }

  // currentState === "full"
  if (
    endOffset >= (bounds.halfY + bounds.collapsedY) / 2 ||
    (vy > 1.65 && dy > 140)
  ) {
    return "collapsed";
  }
  if (dy >= halfStepDown || flickDown) {
    return "half";
  }
  return "full";
}

export function computeSnapDurationMs(
  distancePx: number,
  absVelocityPxPerMs: number
): number {
  return Math.max(
    155,
    Math.min(245, Math.round(170 + distancePx * 0.22 - absVelocityPxPerMs * 35))
  );
}
