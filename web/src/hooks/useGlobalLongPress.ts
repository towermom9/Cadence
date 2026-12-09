import { useEffect } from "react";
import {
  clampLongPressMs,
  exceededLongPressMoveThreshold,
  shouldBypassLongPressClickSuppression,
  shouldIgnoreLongPressTarget,
} from "../utils/longPress";

/**
 * Translates touch long-press gestures anywhere in the dashboard into a standard
 * bubbling `contextmenu` event so every track, playlist, card, and row with an
 * `onContextMenu` handler opens Cadence's action sheet on mobile automatically.
 *
 * Elements inside `[data-swipe-longpress='true']` (SwipeableQueueRow) are skipped
 * so queue swipe + long-press coordination never double-fires.
 */
export function useGlobalLongPress(longPressMs: number | undefined, enabled = true): void {
  useEffect(() => {
    if (!enabled || typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    const delayMs = clampLongPressMs(longPressMs);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let activeTouch: { x: number; y: number; target: HTMLElement } | null = null;
    let suppressUntil = 0;
    let dispatchingSynthetic = false;

    const cancelPending = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      activeTouch = null;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        cancelPending();
        return;
      }

      const rawTarget = e.target;
      const target =
        rawTarget instanceof HTMLElement
          ? rawTarget
          : rawTarget instanceof Node
            ? rawTarget.parentElement
            : null;
      if (!target || shouldIgnoreLongPressTarget(target)) {
        cancelPending();
        return;
      }

      const touch = e.touches[0];
      const startX = touch.clientX;
      const startY = touch.clientY;
      cancelPending();
      activeTouch = { x: startX, y: startY, target };

      timer = setTimeout(() => {
        const pending = activeTouch;
        timer = null;
        activeTouch = null;
        if (!pending || !pending.target.isConnected) return;

        dispatchingSynthetic = true;
        let handled = false;
        try {
          const ctxEvent = new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: pending.x,
            clientY: pending.y,
            button: 2,
          });
          // React onContextMenu handlers call e.preventDefault() -> dispatchEvent returns false
          handled = !pending.target.dispatchEvent(ctxEvent);
        } finally {
          dispatchingSynthetic = false;
        }

        if (handled) {
          suppressUntil = performance.now() + 450;
          try {
            navigator.vibrate?.(15);
          } catch {
            // Ignore haptic restriction errors
          }
        }
      }, delayMs);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!activeTouch) return;
      if (e.touches.length !== 1) {
        cancelPending();
        return;
      }
      const touch = e.touches[0];
      if (
        exceededLongPressMoveThreshold(
          activeTouch.x,
          activeTouch.y,
          touch.clientX,
          touch.clientY
        )
      ) {
        cancelPending();
      }
    };

    const onTouchEnd = () => {
      cancelPending();
    };

    const onScrollCapture = () => {
      cancelPending();
    };

    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < suppressUntil) {
        const targetEl =
          e.target instanceof Element
            ? e.target
            : e.target instanceof Node
              ? e.target.parentElement
              : null;
        if (shouldBypassLongPressClickSuppression(targetEl)) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onContextMenuCapture = (e: MouseEvent) => {
      if (dispatchingSynthetic) return;
      cancelPending();
      if (performance.now() < suppressUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: true });
    document.addEventListener("touchend", onTouchEnd, { passive: true });
    document.addEventListener("touchcancel", onTouchEnd, { passive: true });
    document.addEventListener("scroll", onScrollCapture, { capture: true, passive: true });
    document.addEventListener("click", onClickCapture, { capture: true });
    document.addEventListener("contextmenu", onContextMenuCapture, { capture: true });

    return () => {
      cancelPending();
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onTouchEnd);
      document.removeEventListener("touchcancel", onTouchEnd);
      document.removeEventListener("scroll", onScrollCapture, { capture: true });
      document.removeEventListener("click", onClickCapture, { capture: true });
      document.removeEventListener("contextmenu", onContextMenuCapture, { capture: true });
    };
  }, [enabled, longPressMs]);
}
