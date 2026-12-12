import { createClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase Admin client.
 * NEVER import this module from client components ("use client").
 * Uses SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) configured strictly in server env vars.
 * Returns null safely when the server secret is not yet configured.
 */
export function getSupabaseAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("getSupabaseAdminClient solo puede ejecutarse en el servidor.");
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;

  if (!url || !serviceKey) {
    return null;
  }

  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function isAdminApiConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY)
  );
}
