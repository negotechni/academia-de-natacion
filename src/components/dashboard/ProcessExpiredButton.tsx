"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { processExpiredPackagesAction } from "@/actions/packages";
import { ToastBanner } from "@/components/ui/ToastBanner";

export function ProcessExpiredButton() {
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  async function handleRun() {
    setLoading(true);
    setFeedback(null);
    const res = await processExpiredPackagesAction();
    setLoading(false);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Proceso completado." });
    } else {
      setFeedback({
        type: "error",
        text: res.error ?? "Error al procesar paquetes vencidos.",
      });
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleRun}
        disabled={loading}
        className="btn-secondary text-xs py-2 px-3"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        {loading ? "Procesando..." : "Procesar vencidos"}
      </button>
      {feedback ? (
        <ToastBanner
          type={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}
    </div>
  );
}
