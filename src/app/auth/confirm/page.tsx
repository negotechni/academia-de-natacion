"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Waves } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { APP_NAME } from "@/lib/brand";

function getSafeNext(rawNext: string | null, hashType: string | null): string {
  if (rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")) {
    return rawNext;
  }
  if (hashType === "invite" || hashType === "recovery") {
    return "/cambiar-contrasena";
  }
  return "/";
}

function appendQueryFlag(path: string, flag: string): string {
  return path.includes("?") ? `${path}&${flag}` : `${path}?${flag}`;
}

function AuthConfirmInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [statusText, setStatusText] = useState(
    "Verificando tu enlace seguro..."
  );

  useEffect(() => {
    let active = true;

    async function completeAuth() {
      const rawNext = searchParams.get("next");
      const rawHash =
        typeof window !== "undefined" ? window.location.hash : "";
      const hashParams = new URLSearchParams(
        rawHash.startsWith("#") ? rawHash.slice(1) : rawHash
      );

      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");
      const hashType = hashParams.get("type");
      const hashError =
        hashParams.get("error_description") || hashParams.get("error");
      const safeNext = getSafeNext(rawNext, hashType);

      if (hashError) {
        if (safeNext.startsWith("/activar?")) {
          router.replace(appendQueryFlag(safeNext, "email_link_expired=1"));
          return;
        }
        router.replace("/login?error=auth_callback_expired");
        return;
      }

      const supabase = createClient();

      if (accessToken && refreshToken) {
        if (!active) return;
        setStatusText("Activando tu sesión...");
        const { error: sessErr } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (!active) return;
        if (sessErr) {
          if (safeNext.startsWith("/activar?")) {
            router.replace(appendQueryFlag(safeNext, "email_link_expired=1"));
            return;
          }
          router.replace("/login?error=auth_callback_expired");
          return;
        }
        window.history.replaceState(null, "", window.location.pathname);
        router.replace(safeNext);
        router.refresh();
        return;
      }

      // No hash tokens: check if already signed in or if it's a direct client activation link
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!active) return;

      if (user) {
        router.replace(safeNext);
        router.refresh();
        return;
      }

      if (safeNext.startsWith("/activar?")) {
        router.replace(safeNext);
        return;
      }

      router.replace("/login?error=auth_callback");
    }

    void completeAuth();
    return () => {
      active = false;
    };
  }, [router, searchParams]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0c2d48] via-[#0e4268] to-sky-700 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-2xl border border-white/20 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-sky-700">
          <Waves className="h-6 w-6 animate-pulse" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">{APP_NAME}</h1>
        <p className="text-sm text-slate-600">{statusText}</p>
      </div>
    </div>
  );
}

export default function AuthConfirmPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0c2d48] via-[#0e4268] to-sky-700 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-2xl text-center text-sm text-slate-600">
            Verificando tu enlace seguro...
          </div>
        </div>
      }
    >
      <AuthConfirmInner />
    </Suspense>
  );
}
