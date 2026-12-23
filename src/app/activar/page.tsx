import { createClient } from "@/lib/supabase/server";
import {
  ActivateAccountClient,
  type InvitationInspection,
} from "@/components/portal/ActivateAccountClient";

export const dynamic = "force-dynamic";

export default async function ActivateClientAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; email_link_expired?: string }>;
}) {
  const params = await searchParams;
  const token = (params.token ?? "").trim();
  const emailLinkExpired = params.email_link_expired === "1";
  const supabase = await createClient();

  const [{ data: inspectionData }, { data: userData }] = await Promise.all([
    token
      ? supabase.rpc("inspect_client_invitation", { p_raw_token: token })
      : Promise.resolve({
          data: { valid: false, status: "invalid" } as InvitationInspection,
        }),
    supabase.auth.getUser(),
  ]);

  const inspection = (inspectionData ?? {
    valid: false,
    status: "invalid",
  }) as InvitationInspection;

  return (
    <ActivateAccountClient
      token={token}
      inspection={inspection}
      currentUserEmail={userData.user?.email ?? null}
      emailLinkExpired={emailLinkExpired}
    />
  );
}
