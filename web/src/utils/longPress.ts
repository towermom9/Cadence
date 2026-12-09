export const LONG_PRESS_MOVE_THRESHOLD_PX = 10;

export const LONG_PRESS_IGNORE_SELECTOR = [
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  "[data-drag-handle='true']",
  "[data-swipe-longpress='true']",
  "[data-context-menu='true']",
  "[data-no-longpress='true']",
  "[role='slider']",
].join(", ");

export function clampLongPressMs(value: number | undefined | null): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 450;
  }
  return Math.max(200, Math.min(1200, Math.round(value)));
}

export function exceededLongPressMoveThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx = LONG_PRESS_MOVE_THRESHOLD_PX
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) > thresholdPx;
}

export function shouldIgnoreLongPressTarget(
  target: { closest?: (selector: string) => unknown } | null | undefined
): boolean {
  if (!target || typeof target.closest !== "function") {
    return true;
  }
  return Boolean(target.closest(LONG_PRESS_IGNORE_SELECTOR));
}

export const LONG_PRESS_CLICK_EXEMPT_SELECTOR =
  "[data-context-menu='true'], [data-context-menu-backdrop='true']";

export function shouldBypassLongPressClickSuppression(
  target: { closest?: (selector: string) => unknown } | null | undefined
): boolean {
  if (!target || typeof target.closest !== "function") {
    return false;
  }
  return Boolean(target.closest(LONG_PRESS_CLICK_EXEMPT_SELECTOR));
}
