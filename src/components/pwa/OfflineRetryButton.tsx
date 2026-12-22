"use client";

import { RefreshCw } from "lucide-react";

export function OfflineRetryButton() {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="btn-primary w-full py-3"
    >
      <RefreshCw className="h-4 w-4" />
      Reintentar conexión
    </button>
  );
}
