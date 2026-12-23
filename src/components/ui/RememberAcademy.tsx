"use client";

import { useEffect } from "react";
import { LAST_ACADEMY_STORAGE_KEY } from "@/lib/brand";

export function RememberAcademy({ academyName }: { academyName: string }) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const clean = academyName.trim();
    if (clean) {
      try {
        window.localStorage.setItem(LAST_ACADEMY_STORAGE_KEY, clean);
      } catch {
        // Ignore storage quota / private mode restrictions
      }
    }
  }, [academyName]);

  return null;
}
