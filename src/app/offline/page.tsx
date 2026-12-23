import { Waves, WifiOff } from "lucide-react";
import { OfflineRetryButton } from "@/components/pwa/OfflineRetryButton";
import { APP_NAME } from "@/lib/brand";

export default function OfflinePage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0c2d48] via-[#0e4268] to-sky-700 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-white/20 text-center space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-100 text-sky-700">
          <WifiOff className="h-7 w-7" />
        </div>
        <div className="space-y-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-sky-700">
            <Waves className="h-3.5 w-3.5" /> {APP_NAME}
          </p>
          <h1 className="text-xl font-bold text-slate-900">
            Sin conexión a internet
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Para proteger tus saldos, reservas y asistencias en tiempo real, la
            aplicación necesita conexión activa. Revisa tu red e intenta de
            nuevo.
          </p>
        </div>
        <OfflineRetryButton />
      </div>
    </div>
  );
}
