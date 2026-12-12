import { redirect } from "next/navigation";
import { getPlatformAuthContext } from "@/lib/auth";
import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const ctx = await getPlatformAuthContext();
  if (!ctx) redirect("/login");
  if (ctx.sessionRevoked) redirect("/login?error=session_revoked");
  if (ctx.profile.platform_status === "suspended") redirect("/acceso-suspendido");

  return (
    <ChangePasswordForm
      email={ctx.email}
      mandatory={ctx.profile.must_change_password}
    />
  );
}
