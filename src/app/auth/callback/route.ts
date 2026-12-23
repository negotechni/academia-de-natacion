import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

function getSafeNext(rawNext: string | null, fallback: string): string {
  if (rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")) {
    return rawNext;
  }
  return fallback;
}

function appendQueryFlag(path: string, flag: string): string {
  return path.includes("?") ? `${path}&${flag}` : `${path}?${flag}`;
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const rawNext = searchParams.get("next");
  const authError = searchParams.get("error");

  const defaultNext =
    type === "invite" || type === "recovery" ? "/cambiar-contrasena" : "/";
  const next = getSafeNext(rawNext, defaultNext);

  if (authError) {
    if (next.startsWith("/activar?")) {
      return NextResponse.redirect(
        `${origin}${appendQueryFlag(next, "email_link_expired=1")}`
      );
    }
    return NextResponse.redirect(`${origin}/login?error=auth_callback_expired`);
  }

  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
    if (next.startsWith("/activar?")) {
      return NextResponse.redirect(
        `${origin}${appendQueryFlag(next, "email_link_expired=1")}`
      );
    }
    return NextResponse.redirect(`${origin}/login?error=auth_callback_pkce`);
  }

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
    if (next.startsWith("/activar?")) {
      return NextResponse.redirect(
        `${origin}${appendQueryFlag(next, "email_link_expired=1")}`
      );
    }
    return NextResponse.redirect(`${origin}/login?error=auth_callback_expired`);
  }

  // No server-side query params (?code or ?token_hash):
  // Server-initiated inviteUserByEmail uses implicit flow (#access_token=...&refresh_token=...).
  // Browsers never send #hash fragments to the server, so redirect 302 to our client handler
  // /auth/confirm?next=... which preserves the #fragment and completes session setup cleanly.
  return NextResponse.redirect(
    `${origin}/auth/confirm?next=${encodeURIComponent(next)}`
  );
}
