import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth";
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

  const ctx = await getAuthContext();
  if (!ctx) {
    redirect("/login?error=profile_unavailable");
  }
  if (!ctx.profile.is_active) {
    redirect("/pendiente");
  }
  redirect("/dashboard");
}
