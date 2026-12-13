import { redirect } from "next/navigation";
import { getPlatformAuthContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const ctx = await getPlatformAuthContext();
  if (!ctx) {
    redirect("/login?error=profile_unavailable");
  }
  if (ctx.sessionRevoked) {
    redirect("/login?error=session_revoked");
  }
  if (ctx.profile.platform_status === "suspended") {
    redirect("/acceso-suspendido");
  }
  if (ctx.profile.must_change_password) {
    redirect("/cambiar-contrasena");
  }
  if (ctx.profile.is_superadmin && !ctx.activeMembership && ctx.clientLinks.length === 0) {
    redirect("/superadmin");
  }
  if (ctx.activeMembership) {
    redirect("/dashboard");
  }
  if (ctx.clientLinks.length > 0) {
    redirect("/portal");
  }
  if (ctx.suspendedAcademy) {
    redirect("/academia-suspendida");
  }
  redirect("/pendiente");
}
