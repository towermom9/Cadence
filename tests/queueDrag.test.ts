import { describe, expect, test } from "bun:test";
import {
  canDropTimelineItem,
  isSameDragTimelineItem,
  resolveTimelineDropTarget,
  type DragTimelineItem,
  type TimelineDropCandidate,
} from "../web/src/utils/queueDrag";

describe("web/src/utils/queueDrag timeline hit testing", () => {
  const candidates: TimelineDropCandidate[] = [
    { item: { section: "previous", prevIndex: 0, displayIdx: 0 }, top: 100, bottom: 156 },
    { item: { section: "current" }, top: 158, bottom: 214 },
    { item: { section: "manual", queueIndex: 0 }, top: 216, bottom: 272 },
    { item: { section: "manual", queueIndex: 1 }, top: 274, bottom: 330 },
    { item: { section: "autoplay", queueIndex: 2 }, top: 410, bottom: 466 },
    { item: { section: "autoplay", queueIndex: 3 }, top: 468, bottom: 524 },
  ];

  test("enforces strict Autoplay <-> non-Autoplay isolation", () => {
    const manual: DragTimelineItem = { section: "manual", queueIndex: 0 };
    const current: DragTimelineItem = { section: "current" };
    const previous: DragTimelineItem = { section: "previous", prevIndex: 0, displayIdx: 0 };
    const autoplay: DragTimelineItem = { section: "autoplay", queueIndex: 2 };

    expect(canDropTimelineItem(manual, current)).toBe(true);
    expect(canDropTimelineItem(manual, previous)).toBe(true);
    expect(canDropTimelineItem(current, manual)).toBe(true);
    expect(canDropTimelineItem(manual, autoplay)).toBe(false);
    expect(canDropTimelineItem(current, autoplay)).toBe(false);
    expect(canDropTimelineItem(previous, autoplay)).toBe(false);
    expect(canDropTimelineItem(autoplay, manual)).toBe(false);
    expect(canDropTimelineItem(autoplay, current)).toBe(false);
    expect(canDropTimelineItem(autoplay, { section: "autoplay", queueIndex: 3 })).toBe(true);
  });

  test("resolves gaps, clamping above-first/below-last, and midpoint halves cleanly", () => {
    const source: DragTimelineItem = { section: "manual", queueIndex: 0 };

    // Above the first compatible row
    expect(resolveTimelineDropTarget(40, source, candidates)).toEqual({
      target: { section: "previous", prevIndex: 0, displayIdx: 0 },
      position: "above",
    });

    // Exact 2px gap between current (bottom 214) and manual[0] (top 216) still resolves
    const inGap = resolveTimelineDropTarget(215, source, candidates);
    expect(inGap).not.toBeNull();

    // Upper half vs lower half of manual[1] (274..330, center 302)
    expect(resolveTimelineDropTarget(285, source, candidates)).toEqual({
      target: { section: "manual", queueIndex: 1 },
      position: "above",
    });
    expect(resolveTimelineDropTarget(315, source, candidates)).toEqual({
      target: { section: "manual", queueIndex: 1 },
      position: "below",
    });

    // Dragging a manual track down over the Autoplay divider/list clamps to below last manual track
    expect(resolveTimelineDropTarget(450, source, candidates)).toEqual({
      target: { section: "manual", queueIndex: 1 },
      position: "below",
    });

    // Dragging an Autoplay track above the Autoplay section clamps to above first Autoplay track
    const autoSource: DragTimelineItem = { section: "autoplay", queueIndex: 3 };
    expect(resolveTimelineDropTarget(200, autoSource, candidates)).toEqual({
      target: { section: "autoplay", queueIndex: 2 },
      position: "above",
    });
  });

  test("canonicalizes every internal gap to one single above-lower-row slot while keeping below on the last row", () => {
    const manualSource: DragTimelineItem = { section: "manual", queueIndex: 0 };
    const autoSource: DragTimelineItem = { section: "autoplay", queueIndex: 2 };

    // previous (100..156, center 128) -> current (158..214, center 186)
    const prevToCurrentExpected = {
      target: { section: "current" } as DragTimelineItem,
      position: "above" as const,
    };
    expect(resolveTimelineDropTarget(140, manualSource, candidates)).toEqual(prevToCurrentExpected);
    expect(resolveTimelineDropTarget(157, manualSource, candidates)).toEqual(prevToCurrentExpected);
    expect(resolveTimelineDropTarget(170, manualSource, candidates)).toEqual(prevToCurrentExpected);

    // current (158..214, center 186) -> manual[0] (216..272, center 244)
    const currentToManualExpected = {
      target: { section: "manual", queueIndex: 0 } as DragTimelineItem,
      position: "above" as const,
    };
    expect(resolveTimelineDropTarget(200, manualSource, candidates)).toEqual(
      currentToManualExpected
    );
    expect(resolveTimelineDropTarget(215, manualSource, candidates)).toEqual(
      currentToManualExpected
    );
    expect(resolveTimelineDropTarget(230, manualSource, candidates)).toEqual(
      currentToManualExpected
    );

    // manual[0] (216..272, center 244) -> manual[1] (274..330, center 302)
    const manualGapExpected = {
      target: { section: "manual", queueIndex: 1 } as DragTimelineItem,
      position: "above" as const,
    };
    expect(resolveTimelineDropTarget(260, manualSource, candidates)).toEqual(manualGapExpected);
    expect(resolveTimelineDropTarget(273, manualSource, candidates)).toEqual(manualGapExpected);
    expect(resolveTimelineDropTarget(285, manualSource, candidates)).toEqual(manualGapExpected);

    // Lower half of the last compatible non-autoplay row still resolves to "below"
    expect(resolveTimelineDropTarget(315, manualSource, candidates)).toEqual({
      target: { section: "manual", queueIndex: 1 },
      position: "below",
    });

    // autoplay[0] (410..466, center 438) -> autoplay[1] (468..524, center 496)
    const autoGapExpected = {
      target: { section: "autoplay", queueIndex: 3 } as DragTimelineItem,
      position: "above" as const,
    };
    expect(resolveTimelineDropTarget(450, autoSource, candidates)).toEqual(autoGapExpected);
    expect(resolveTimelineDropTarget(467, autoSource, candidates)).toEqual(autoGapExpected);
    expect(resolveTimelineDropTarget(480, autoSource, candidates)).toEqual(autoGapExpected);

    // Lower half of the last compatible autoplay row still resolves to "below"
    expect(resolveTimelineDropTarget(510, autoSource, candidates)).toEqual({
      target: { section: "autoplay", queueIndex: 3 },
      position: "below",
    });
  });

  test("compares DragTimelineItem identity accurately", () => {
    expect(isSameDragTimelineItem({ section: "current" }, { section: "current" })).toBe(true);
    expect(
      isSameDragTimelineItem({ section: "manual", queueIndex: 1 }, { section: "manual", queueIndex: 1 })
    ).toBe(true);
    expect(
      isSameDragTimelineItem({ section: "manual", queueIndex: 1 }, { section: "autoplay", queueIndex: 1 })
    ).toBe(false);
    expect(isSameDragTimelineItem(null, { section: "current" })).toBe(false);
  });
});
