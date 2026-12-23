"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";
import { Check, Eye, Sparkles } from "lucide-react";

const STORAGE_KEY = "nadoflow_easy_mode";
const CHANGE_EVENT = "nadoflow-view-mode-change";

interface ViewModeContextValue {
  easyMode: boolean;
  setEasyMode: (enabled: boolean) => void;
  toggleEasyMode: () => void;
}

const ViewModeContext = createContext<ViewModeContextValue>({
  easyMode: false,
  setEasyMode: () => {},
  toggleEasyMode: () => {},
});

function subscribe(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) callback();
  };
  const onCustom = () => callback();
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onCustom);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onCustom);
  };
}

function getSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function getServerSnapshot(): boolean {
  return false;
}

export function ViewModeProvider({ children }: { children: React.ReactNode }) {
  const easyMode = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (easyMode) {
      document.documentElement.setAttribute("data-view-mode", "easy");
    } else {
      document.documentElement.removeAttribute("data-view-mode");
    }
  }, [easyMode]);

  const setEasyMode = useCallback((enabled: boolean) => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      // Ignore storage quota / privacy mode errors
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  const toggleEasyMode = useCallback(() => {
    setEasyMode(!getSnapshot());
  }, [setEasyMode]);

  return (
    <ViewModeContext.Provider
      value={{ easyMode, setEasyMode, toggleEasyMode }}
    >
      {children}
    </ViewModeContext.Provider>
  );
}

export function useViewMode() {
  return useContext(ViewModeContext);
}

export function ViewModeToggle({
  variant = "header-light",
  className = "",
}: {
  variant?: "header-light" | "header-dark" | "sidebar" | "card";
  className?: string;
}) {
  const { easyMode, toggleEasyMode } = useViewMode();

  if (variant === "sidebar") {
    return (
      <button
        type="button"
        onClick={toggleEasyMode}
        aria-pressed={easyMode}
        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition cursor-pointer ${
          easyMode
            ? "bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-400/50 hover:bg-emerald-500/35"
            : "bg-white/10 text-sky-100 ring-1 ring-white/15 hover:bg-white/15"
        } ${className}`}
      >
        <span className="inline-flex items-center gap-2">
          {easyMode ? (
            <Check className="h-4 w-4 text-emerald-300 shrink-0" />
          ) : (
            <Eye className="h-4 w-4 text-sky-300 shrink-0" />
          )}
          {easyMode ? "Modo Fácil: ACTIVADO" : "Activar Modo Fácil"}
        </span>
        <span
          className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition ${
            easyMode ? "bg-emerald-400 justify-end" : "bg-white/20 justify-start"
          }`}
        >
          <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
        </span>
      </button>
    );
  }

  if (variant === "header-dark") {
    return (
      <button
        type="button"
        onClick={toggleEasyMode}
        aria-pressed={easyMode}
        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
          easyMode
            ? "bg-emerald-500 text-white shadow-xs hover:bg-emerald-600"
            : "bg-white/15 text-sky-100 hover:bg-white/25"
        } ${className}`}
        title="Cambiar entre Vista Completa y Modo Fácil (letra grande y botones simples)"
      >
        {easyMode ? (
          <Check className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Eye className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{easyMode ? "Modo Fácil ON" : "Modo Fácil"}</span>
      </button>
    );
  }

  if (variant === "card") {
    return (
      <button
        type="button"
        onClick={toggleEasyMode}
        aria-pressed={easyMode}
        className={`inline-flex items-center justify-center gap-2.5 rounded-2xl px-5 py-3.5 text-sm font-bold transition shadow-xs cursor-pointer ${
          easyMode
            ? "bg-emerald-600 text-white hover:bg-emerald-700"
            : "bg-sky-600 text-white hover:bg-sky-700"
        } ${className}`}
      >
        {easyMode ? (
          <>
            <Check className="h-5 w-5 shrink-0" />
            Modo Fácil activado (tocar para volver a Vista Completa)
          </>
        ) : (
          <>
            <Sparkles className="h-5 w-5 shrink-0" />
            Activar Modo Fácil (letra grande y botones simples)
          </>
        )}
      </button>
    );
  }

  // Default: header-light (mobile top bar)
  return (
    <button
      type="button"
      onClick={toggleEasyMode}
      aria-pressed={easyMode}
      className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
        easyMode
          ? "bg-emerald-600 text-white shadow-xs hover:bg-emerald-700"
          : "bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100"
      } ${className}`}
      title="Activar o desactivar Modo Fácil (botones y letra más grandes)"
    >
      {easyMode ? (
        <Check className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Eye className="h-3.5 w-3.5 shrink-0" />
      )}
      <span>{easyMode ? "Fácil ON" : "Modo Fácil"}</span>
    </button>
  );
}
