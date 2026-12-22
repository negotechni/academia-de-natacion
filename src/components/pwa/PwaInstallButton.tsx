"use client";

import { Download, Smartphone } from "lucide-react";
import { usePwaInstall } from "./PwaInstallProvider";

type ButtonVariant = "header-dark" | "sidebar" | "mobile-light" | "login-link" | "banner";

export function PwaInstallButton({
  variant = "header-dark",
  label = "Instalar app",
}: {
  variant?: ButtonVariant;
  label?: string;
}) {
  const { isInstalled, canNativeInstall, triggerInstall } = usePwaInstall();

  if (isInstalled) return null;

  if (variant === "sidebar") {
    return (
      <button
        type="button"
        onClick={() => void triggerInstall()}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/25 cursor-pointer"
      >
        <Download className="h-4 w-4 text-sky-300" />
        {canNativeInstall ? label : "Instalar app"}
      </button>
    );
  }

  if (variant === "mobile-light") {
    return (
      <button
        type="button"
        onClick={() => void triggerInstall()}
        aria-label={label}
        title={label}
        className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{label}</span>
      </button>
    );
  }

  if (variant === "login-link") {
    return (
      <button
        type="button"
        onClick={() => void triggerInstall()}
        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 transition cursor-pointer"
      >
        <Smartphone className="h-3.5 w-3.5 text-sky-600" />
        {label}
      </button>
    );
  }

  if (variant === "banner") {
    return (
      <div className="card p-4 border-sky-200 bg-sky-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white">
            <Smartphone className="h-5 w-5" />
          </div>
          <div className="text-xs text-sky-950">
            <p className="font-bold text-sm">
              Instala la app en tu teléfono o computadora
            </p>
            <p className="text-sky-800 mt-0.5">
              Accede más rápido a tu saldo, calendario y reservas desde tu
              pantalla de inicio.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void triggerInstall()}
          className="btn-primary text-xs py-2 px-4 shrink-0"
        >
          <Download className="h-4 w-4" />
          {label}
        </button>
      </div>
    );
  }

  // Default: header-dark (Client Portal & Superadmin dark header)
  return (
    <button
      type="button"
      onClick={() => void triggerInstall()}
      className="rounded-xl bg-sky-500/25 border border-sky-400/35 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/35 inline-flex items-center gap-1.5 cursor-pointer"
    >
      <Download className="h-3.5 w-3.5" />
      <span>{label}</span>
    </button>
  );
}
