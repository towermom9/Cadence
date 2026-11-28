export type DragTimelineItem =
  | { section: "previous"; prevIndex: number; displayIdx: number }
  | { section: "current" }
  | { section: "manual"; queueIndex: number }
  | { section: "autoplay"; queueIndex: number };

export interface TimelineDropCandidate {
  item: DragTimelineItem;
  top: number;
  bottom: number;
}

export function isSameDragTimelineItem(
  a: DragTimelineItem | null,
  b: DragTimelineItem | null
): boolean {
  if (!a || !b || a.section !== b.section) return false;
  if (a.section === "current") return true;
  if (a.section === "previous" && b.section === "previous") {
    return a.prevIndex === b.prevIndex && a.displayIdx === b.displayIdx;
  }
  if (
    (a.section === "manual" && b.section === "manual") ||
    (a.section === "autoplay" && b.section === "autoplay")
  ) {
    return a.queueIndex === b.queueIndex;
  }
  return false;
}

export function canDropTimelineItem(
  source: DragTimelineItem,
  target: DragTimelineItem
): boolean {
  // Strictly disallow dragging between Autoplay and main/past/current queue
  if (source.section === "autoplay" || target.section === "autoplay") {
    return source.section === "autoplay" && target.section === "autoplay";
  }
  return true;
}

export function resolveTimelineDropTarget(
  clientY: number,
  source: DragTimelineItem,
  candidates: TimelineDropCandidate[]
): { target: DragTimelineItem; position: "above" | "below" } | null {
  const compatible = candidates.filter((c) => canDropTimelineItem(source, c.item));
  if (compatible.length === 0) return null;

  const first = compatible[0];
  if (clientY < first.top) {
    return { target: first.item, position: "above" };
  }

  const last = compatible[compatible.length - 1];
  if (clientY > last.bottom) {
    return { target: last.item, position: "below" };
  }

  let best = compatible[0];
  let bestDist = Infinity;
  let bestCenter = (best.top + best.bottom) / 2;

  for (const candidate of compatible) {
    const center = (candidate.top + candidate.bottom) / 2;
    const dist = Math.abs(clientY - center);
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
      bestCenter = center;
    }
  }

  return {
    target: best.item,
    position: clientY >= bestCenter ? "below" : "above",
  };
}
