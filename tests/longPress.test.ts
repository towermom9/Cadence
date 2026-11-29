import { describe, expect, test } from "bun:test";
import {
  LONG_PRESS_IGNORE_SELECTOR,
  clampLongPressMs,
  exceededLongPressMoveThreshold,
  shouldIgnoreLongPressTarget,
} from "../web/src/utils/longPress";

describe("web/src/utils/longPress", () => {
  test("clamps long-press delay to 200ms - 1200ms with 450ms fallback", () => {
    expect(clampLongPressMs(undefined)).toBe(450);
    expect(clampLongPressMs(Number.NaN)).toBe(450);
    expect(clampLongPressMs(50)).toBe(200);
    expect(clampLongPressMs(600)).toBe(600);
    expect(clampLongPressMs(2500)).toBe(1200);
  });

  test("detects movement beyond touch slop radius accurately", () => {
    expect(exceededLongPressMoveThreshold(100, 100, 106, 107)).toBe(false); // ~9.2px
    expect(exceededLongPressMoveThreshold(100, 100, 108, 108)).toBe(true); // ~11.3px
    expect(exceededLongPressMoveThreshold(100, 100, 100, 111)).toBe(true);
  });

  test("ignores form controls, sliders, drag handles, open menus, and swipe rows", () => {
    expect(shouldIgnoreLongPressTarget(null)).toBe(true);
    expect(
      shouldIgnoreLongPressTarget({
        closest: (selector) => (selector === LONG_PRESS_IGNORE_SELECTOR ? {} : null),
      })
    ).toBe(true);
    expect(
      shouldIgnoreLongPressTarget({
        closest: () => null,
      })
    ).toBe(false);
    expect(LONG_PRESS_IGNORE_SELECTOR).toContain("[data-swipe-longpress='true']");
    expect(LONG_PRESS_IGNORE_SELECTOR).toContain("[data-drag-handle='true']");
    expect(LONG_PRESS_IGNORE_SELECTOR).toContain("[data-context-menu='true']");
    expect(LONG_PRESS_IGNORE_SELECTOR).toContain("input");
    expect(LONG_PRESS_IGNORE_SELECTOR).toContain("[role='slider']");
  });
});
