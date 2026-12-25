import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type { ToastLevel } from "@shared/types";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  level: ToastLevel;
  message: string;
  action?: ToastAction;
}

export interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss?: (id: number) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(8.25rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-sm flex-col gap-2 lg:inset-x-auto lg:bottom-24 lg:left-6 lg:right-auto lg:top-auto lg:mx-0 lg:w-full"
    >
      {toasts.map((toast) => {
        const icon =
          toast.level === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : toast.level === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-violet-400" />
          );

        const borderClass =
          toast.level === "error"
            ? "border-rose-500/30 bg-zinc-900/95"
            : toast.level === "success"
              ? "border-emerald-500/30 bg-zinc-900/95"
              : "border-white/10 bg-zinc-900/95";

        return (
          <div
            key={toast.id}
            role={toast.level === "error" ? "alert" : "status"}
            className={`animate-toast-in pointer-events-auto flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm text-zinc-100 shadow-xl backdrop-blur-md ${borderClass}`}
          >
            <div className="shrink-0">{icon}</div>
            <p className="min-w-0 flex-1 leading-snug">{toast.message}</p>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick();
                  onDismiss?.(toast.id);
                }}
                style={{
                  backgroundColor: "var(--cadence-accent)",
                  color: "var(--cadence-accent-fg)",
                }}
                className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition hover:brightness-110 active:scale-95"
              >
                {toast.action.label}
              </button>
            )}
            {onDismiss && (
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                className="shrink-0 rounded-md p-0.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
