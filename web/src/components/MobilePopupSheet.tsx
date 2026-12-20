import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export interface MobilePopupSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  headerAction?: ReactNode;
  children: ReactNode;
  maxWidthClass?: string;
}

export function MobilePopupSheet({
  open,
  onClose,
  title,
  subtitle,
  badge,
  headerAction,
  children,
  maxWidthClass = "max-w-md",
}: MobilePopupSheetProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const closingFromPropRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      if (closingFromPropRef.current) {
        closingFromPropRef.current = false;
        return;
      }
      onCloseRef.current();
    };

    dialog.addEventListener("close", handleClose);
    return () => {
      dialog.removeEventListener("close", handleClose);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      closingFromPropRef.current = false;
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      closingFromPropRef.current = true;
      dialog.close();
    }
  }, [open]);

  // Fallback for browsers (e.g. Safari) without native closedby="any" light-dismiss
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof HTMLDialogElement !== "undefined" && "closedBy" in HTMLDialogElement.prototype) {
      return;
    }

    let pressedOutside = false;
    const isOutsidePanel = (clientX: number, clientY: number) => {
      const panel = panelRef.current;
      if (!panel) return false;
      const rect = panel.getBoundingClientRect();
      return (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = dialog.open && isOutsidePanel(e.clientX, e.clientY);
    };

    const handlePointerUp = (e: PointerEvent) => {
      const shouldClose = pressedOutside && dialog.open && isOutsidePanel(e.clientX, e.clientY);
      pressedOutside = false;
      if (shouldClose) {
        dialog.close();
      }
    };

    const handlePointerCancel = () => {
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);
    dialog.addEventListener("pointercancel", handlePointerCancel);
    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
      dialog.removeEventListener("pointercancel", handlePointerCancel);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      className="cadence-popup-dialog"
    >
      {open && (
        <div
          ref={panelRef}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          onTouchCancel={(e) => e.stopPropagation()}
          className={`animate-sheet-in mx-2.5 mb-[calc(0.625rem+env(safe-area-inset-bottom))] flex max-h-[82dvh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#212121] text-zinc-100 shadow-2xl select-none`}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5">
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <h2 id={titleId} className="truncate text-base font-bold leading-snug text-white">
                  {title}
                </h2>
                {badge}
              </div>
              {subtitle && <p className="mt-0.5 truncate text-xs text-zinc-400">{subtitle}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {headerAction}
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                aria-label="Close menu"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5">
            {children}
          </div>
        </div>
      )}
    </dialog>
  );
}
