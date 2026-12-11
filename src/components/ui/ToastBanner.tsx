"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export function ToastBanner({
  type,
  message,
  onDismiss,
}: {
  type: "success" | "error" | "info";
  message: string | null | undefined;
  onDismiss?: () => void;
}) {
  if (!message) return null;

  const styles = {
    success: "bg-emerald-50 border-emerald-200 text-emerald-900",
    error: "bg-rose-50 border-rose-200 text-rose-900",
    info: "bg-sky-50 border-sky-200 text-sky-900",
  }[type];

  const Icon =
    type === "success"
      ? CheckCircle2
      : type === "error"
        ? AlertCircle
        : Info;

  return (
    <div
      role="status"
      className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${styles}`}
    >
      <Icon className="h-4 w-4 shrink-0 mt-0.5" />
      <span className="flex-1">{message}</span>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-md p-0.5 opacity-70 hover:opacity-100"
          aria-label="Cerrar mensaje"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
