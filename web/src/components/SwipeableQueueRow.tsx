import { useEffect, useRef, type MouseEvent, type ReactNode, type TouchEvent } from "react";
import { Trash2 } from "lucide-react";

interface Props {
  swipeEnabled: boolean;
  longPressMs?: number;
  resetKey?: string | number;
  onSwipeRemove?: () => void;
  onLongPress?: (x: number, y: number) => void;
  children: ReactNode;
  className?: string;
}

export function SwipeableQueueRow({
  swipeEnabled,
  longPressMs = 450,
  resetKey,
  onSwipeRemove,
  onLongPress,
  children,
  className = "",
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const trashLeftRef = useRef<HTMLDivElement>(null);
  const trashRightRef = useRef<HTMLDivElement>(null);

  const touchStartRef = useRef<{
    x: number;
    y: number;
    time: number;
    lastX: number;
    lastTime: number;
    vx: number;
  } | null>(null);
  const modeRef = useRef<"idle" | "swipe" | "scroll" | "longpress">("idle");
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offsetRef = useRef(0);
  const removingRef = useRef(false);

  const clearTimers = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const applySwipeVisual = (dx: number, animate: boolean) => {
    offsetRef.current = dx;
    const content = contentRef.current;
    const backdrop = backdropRef.current;
    const trashLeft = trashLeftRef.current;
    const trashRight = trashRightRef.current;
    const transitionValue = animate ? "transform 150ms ease-out" : "none";

    if (content) {
      content.style.transition = transitionValue;
      content.style.transform = dx === 0 ? "translate3d(0, 0, 0)" : `translate3d(${dx}px, 0, 0)`;
    }

    if (backdrop) {
      const absDx = Math.abs(dx);
      backdrop.style.transition = animate ? "transform 150ms ease-out, opacity 150ms ease-out" : "none";
      if (absDx <= 2) {
        backdrop.style.opacity = "0";
        backdrop.style.transform = "translate3d(-100%, 0, 0)";
      } else {
        backdrop.style.opacity = "1";
        backdrop.style.transform =
          dx > 0
            ? `translate3d(calc(-100% + ${dx}px), 0, 0)`
            : `translate3d(calc(100% + ${dx}px), 0, 0)`;
      }
    }

    if (trashLeft) {
      trashLeft.style.opacity = dx >= 32 ? "1" : "0";
    }
    if (trashRight) {
      trashRight.style.opacity = dx <= -32 ? "1" : "0";
    }
  };

  useEffect(() => {
    clearTimers();
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    removingRef.current = false;
    modeRef.current = "idle";
    applySwipeVisual(0, false);
  }, [resetKey]);

  useEffect(() => {
    return () => {
      clearTimers();
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const triggerSuppressClick = () => {
    suppressClickRef.current = true;
    if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = setTimeout(() => {
      suppressClickRef.current = false;
    }, 380);
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (removingRef.current || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-drag-handle='true'], button, a, input")) {
      return;
    }

    const touch = e.touches[0];
    const now = performance.now();
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: now,
      lastX: touch.clientX,
      lastTime: now,
      vx: 0,
    };
    modeRef.current = "idle";
    applySwipeVisual(0, false);

    clearTimers();
    if (onLongPress) {
      const startX = touch.clientX;
      const startY = touch.clientY;
      const delayMs = Math.max(200, Math.min(1200, Math.round(longPressMs || 450)));
      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        if (modeRef.current === "idle") {
          modeRef.current = "longpress";
          triggerSuppressClick();
          try {
            navigator.vibrate?.(15);
          } catch {
            // Ignore vibration restrictions
          }
          onLongPress(startX, startY);
        }
      }, delayMs);
    }
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start || e.touches.length !== 1 || removingRef.current) return;
    const touch = e.touches[0];
    const now = performance.now();
    start.vx = (touch.clientX - start.lastX) / Math.max(1, now - start.lastTime);
    start.lastX = touch.clientX;
    start.lastTime = now;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (modeRef.current === "longpress" || modeRef.current === "scroll") {
      return;
    }

    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      clearTimers();
    }

    if (modeRef.current === "idle") {
      if (swipeEnabled && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        modeRef.current = "swipe";
      } else if (Math.abs(dy) > 12) {
        modeRef.current = "scroll";
        return;
      } else {
        return;
      }
    }

    if (modeRef.current === "swipe") {
      if (e.cancelable) e.preventDefault();
      applySwipeVisual(dx, false);
    }
  };

  const handleTouchEnd = () => {
    clearTimers();
    const start = touchStartRef.current;
    touchStartRef.current = null;

    if (!start) return;
    if (modeRef.current !== "swipe") {
      modeRef.current = "idle";
      return;
    }

    const dx = offsetRef.current;
    const width = containerRef.current?.offsetWidth || 320;
    const threshold = Math.min(88, width * 0.25);
    const fastFlick = Math.abs(start.vx) > 0.42 && Math.abs(dx) > 40;

    modeRef.current = "idle";

    if ((Math.abs(dx) >= threshold || fastFlick) && onSwipeRemove) {
      triggerSuppressClick();
      removingRef.current = true;
      const exitX = dx > 0 ? width + 40 : -(width + 40);
      applySwipeVisual(exitX, true);
      onSwipeRemove();
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => {
        resetTimerRef.current = null;
        removingRef.current = false;
        applySwipeVisual(0, false);
      }, 900);
    } else {
      if (Math.abs(dx) > 12) {
        triggerSuppressClick();
      }
      applySwipeVisual(0, true);
    }
  };

  const handleClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <div
      ref={containerRef}
      data-swipe-longpress="true"
      style={{ WebkitTouchCallout: "none" }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onClickCapture={handleClickCapture}
      className={`relative w-full min-w-0 overflow-hidden touch-pan-y select-none ${className}`}
    >
      <div
        ref={backdropRef}
        aria-hidden="true"
        style={{ opacity: 0, transform: "translate3d(-100%, 0, 0)" }}
        className="pointer-events-none absolute inset-0 bg-[#ef4444] will-change-transform"
      />
      <div
        ref={trashLeftRef}
        aria-hidden="true"
        style={{ opacity: 0 }}
        className="pointer-events-none absolute inset-y-0 left-4 flex items-center transition-opacity duration-75"
      >
        <Trash2 className="h-5 w-5 shrink-0 text-white" />
      </div>
      <div
        ref={trashRightRef}
        aria-hidden="true"
        style={{ opacity: 0 }}
        className="pointer-events-none absolute inset-y-0 right-4 flex items-center transition-opacity duration-75"
      >
        <Trash2 className="h-5 w-5 shrink-0 text-white" />
      </div>
      <div
        ref={contentRef}
        className="relative w-full min-w-0 will-change-transform"
      >
        {children}
      </div>
    </div>
  );
}
