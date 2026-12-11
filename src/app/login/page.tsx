import { createClient } from "@/lib/supabase/server";
import { AuthForm } from "@/components/auth/AuthForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const supabase = await createClient();
  const { data: needsSetup } = await supabase.rpc("is_initial_setup_needed");

  return <AuthForm mode="login" isInitialSetup={Boolean(needsSetup)} />;
}
