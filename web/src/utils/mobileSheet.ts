export const MOBILE_SHEET_FULL_Y = 68;
export const MOBILE_SHEET_PEEK_H = 64;

export interface MobileSheetBounds {
  rootWidth: number;
  rootHeight: number;
  fullY: number;
  halfY: number;
  collapsedY: number;
  volumeOpen: boolean;
}

export interface MobileSheetMetrics {
  sheetY: number;
  controlsBottomY: number;
  pHalf: number;
  pFull: number;
  artX: number;
  artY: number;
  artW: number;
  artH: number;
  artR: number;
  scrimOpacity: number;
  heroUiOpacity: number;
  heroUiOffsetY: number;
  miniBarOpacity: number;
  pillsOpacity: number;
  pillsMaxH: number;
  pillsMt: number;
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

  return {
    rootWidth: safeWidth,
    rootHeight: safeHeight,
    fullY,
    halfY,
    collapsedY,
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

  let artX: number;
  let artY: number;
  let artW: number;
  let artH: number;
  let artR: number;

  if (pFull <= 0) {
    artX = lerp(cArtX, 0, pHalf);
    artY = lerp(cArtY, 0, pHalf);
    artW = lerp(cArtSize, bounds.rootWidth, pHalf);
    artH = lerp(cArtSize, bounds.halfY, pHalf);
    artR = lerp(16, 0, pHalf);
  } else {
    artX = lerp(0, 16, pFull);
    artY = lerp(0, 12, pFull);
    artW = lerp(bounds.rootWidth, 44, pFull);
    artH = lerp(bounds.halfY, 44, pFull);
    artR = lerp(0, 8, pFull);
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
  const pillsMaxH = (1 - pHalf) * 44;
  const pillsMt = (1 - pHalf) * 12;

  return {
    sheetY: clampedY,
    controlsBottomY,
    pHalf,
    pFull,
    artX,
    artY,
    artW,
    artH,
    artR,
    scrimOpacity,
    heroUiOpacity,
    heroUiOffsetY,
    miniBarOpacity,
    pillsOpacity,
    pillsMaxH,
    pillsMt,
  };
}
