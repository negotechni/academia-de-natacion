"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="card p-8 max-w-lg mx-auto mt-10 text-center space-y-4">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h2 className="text-lg font-bold text-slate-900">
        Ocurrió un error al cargar esta sección
      </h2>
      <p className="text-sm text-slate-600">
        {error.message || "Intenta recargar la vista nuevamente."}
      </p>
      <div className="pt-2">
        <button type="button" onClick={reset} className="btn-primary">
          <RotateCcw className="h-4 w-4" /> Reintentar
        </button>
      </div>
    </div>
  );
}
