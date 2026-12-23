"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Download,
  Monitor,
  PlusSquare,
  Share,
  Smartphone,
  Waves,
  X,
} from "lucide-react";

import { APP_NAME } from "@/lib/brand";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
}

interface PwaContextValue {
  isInstalled: boolean;
  canNativeInstall: boolean;
  isIos: boolean;
  triggerInstall: () => Promise<void>;
  openGuide: () => void;
}

const PwaContext = createContext<PwaContextValue>({
  isInstalled: false,
  canNativeInstall: false,
  isIos: false,
  triggerInstall: async () => {},
  openGuide: () => {},
});

export function usePwaInstall() {
  return useContext(PwaContext);
}

function subscribeDisplayMode(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia("(display-mode: standalone)");
  mql.addEventListener("change", callback);
  window.addEventListener("appinstalled", callback);
  return () => {
    mql.removeEventListener("change", callback);
    window.removeEventListener("appinstalled", callback);
  };
}

function getIsStandaloneSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean(nav.standalone)
  );
}

function getIsIosSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1)
  );
}

const emptySubscribe = () => () => {};

export function PwaInstallProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const isStandalone = useSyncExternalStore(
    subscribeDisplayMode,
    getIsStandaloneSnapshot,
    () => false
  );
  const isIos = useSyncExternalStore(
    emptySubscribe,
    getIsIosSnapshot,
    () => false
  );

  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [justInstalled, setJustInstalled] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  // Register Service Worker & listen to install prompt events
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch((err) => {
          console.warn("[PWA] Service worker registration skipped:", err);
        });
    }

    function handleBeforeInstall(e: Event) {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    }

    function handleInstalled() {
      setDeferredPrompt(null);
      setJustInstalled(true);
      setGuideOpen(false);
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const isInstalled = isStandalone || justInstalled;

  const triggerInstall = useCallback(async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setJustInstalled(true);
      }
      setDeferredPrompt(null);
      return;
    }
    setGuideOpen(true);
  }, [deferredPrompt]);

  const openGuide = useCallback(() => setGuideOpen(true), []);

  const value = useMemo<PwaContextValue>(
    () => ({
      isInstalled,
      canNativeInstall: Boolean(deferredPrompt),
      isIos,
      triggerInstall,
      openGuide,
    }),
    [isInstalled, deferredPrompt, isIos, triggerInstall, openGuide]
  );

  return (
    <PwaContext.Provider value={value}>
      {children}

      {guideOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Cómo instalar la aplicación"
        >
          <div className="my-auto w-full max-w-md rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0c2d48] to-sky-600 text-white shadow-xs">
                  <Waves className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Instalar {APP_NAME}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Funciona para Portal de Clientes y Panel de Administrador
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isIos ? (
              <div className="space-y-3 text-sm text-slate-700">
                <p className="text-xs font-semibold uppercase tracking-wide text-sky-700 flex items-center gap-1.5">
                  <Smartphone className="h-4 w-4" /> En iPhone o iPad (Safari)
                </p>
                <ol className="space-y-2.5 text-xs sm:text-sm leading-relaxed">
                  <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 border border-slate-200">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">
                      1
                    </span>
                    <span>
                      Toca el botón{" "}
                      <strong className="inline-flex items-center gap-1 text-sky-800">
                        <Share className="h-3.5 w-3.5" /> Compartir
                      </strong>{" "}
                      en la barra inferior de Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 border border-slate-200">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">
                      2
                    </span>
                    <span>
                      Desliza hacia abajo y elige{" "}
                      <strong className="inline-flex items-center gap-1 text-sky-800">
                        <PlusSquare className="h-3.5 w-3.5" /> Agregar a
                        pantalla de inicio
                      </strong>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 border border-slate-200">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">
                      3
                    </span>
                    <span>
                      Pulsa <strong>Agregar</strong>. Se abrirá como una app
                      nativa a pantalla completa.
                    </span>
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3 text-xs sm:text-sm text-slate-700">
                <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200 space-y-1.5">
                  <p className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Smartphone className="h-4 w-4 text-sky-600" />
                    En teléfono Android (Chrome / Edge)
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Abre el menú <strong>⋮</strong> del navegador y selecciona{" "}
                    <strong>“Instalar aplicación”</strong> o{" "}
                    <strong>“Agregar a pantalla principal”</strong>.
                  </p>
                </div>

                <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200 space-y-1.5">
                  <p className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Monitor className="h-4 w-4 text-sky-600" />
                    En computadora (Windows / macOS — Chrome o Edge)
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Haz clic en el icono{" "}
                    <strong className="inline-flex items-center gap-1 text-sky-800">
                      <Download className="h-3.5 w-3.5" /> Instalar
                    </strong>{" "}
                    a la derecha de la barra de direcciones (o en el menú{" "}
                    <strong>⋮ → Guardar y compartir → Instalar página como app</strong>
                    ).
                  </p>
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-500 bg-sky-50/70 border border-sky-200/80 rounded-xl p-3">
              Al abrir la app instalada, reconocerá automáticamente si iniciaste
              sesión como <strong>cliente/responsable</strong> (Portal de
              Clientes) o como <strong>personal/administrador</strong> (Panel de
              gestión).
            </p>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="btn-primary text-xs py-2 px-4"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </PwaContext.Provider>
  );
}
