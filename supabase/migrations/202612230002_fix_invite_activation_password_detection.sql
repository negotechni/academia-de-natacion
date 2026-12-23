-- Migration 0021: Fix invitation account_exists/needs_password detection for passwordless invited users
-- and add service_role-only helper to safely complete activation for passwordless/unconfirmed accounts.

CREATE OR REPLACE FUNCTION public.inspect_client_invitation(p_raw_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text;
  v_inv public.client_invitations%ROWTYPE;
  v_academy public.academies%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
  v_student_names text[];
  v_effective_status text;
  v_account_exists boolean := false;
  v_needs_password boolean := true;
BEGIN
  IF p_raw_token IS NULL OR length(trim(p_raw_token)) < 16 THEN
    RETURN jsonb_build_object('valid', false, 'status', 'invalid');
  END IF;

  v_hash := encode(extensions.digest(trim(p_raw_token), 'sha256'), 'hex');
  SELECT * INTO v_inv FROM public.client_invitations WHERE token_hash = v_hash LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'status', 'invalid');
  END IF;

  SELECT * INTO v_academy FROM public.academies WHERE id = v_inv.academy_id;
  SELECT * INTO v_settings FROM public.academy_settings WHERE academy_id = v_inv.academy_id;

  v_effective_status := v_inv.status;
  IF v_inv.status = 'pending' AND v_inv.expires_at <= now() THEN
    v_effective_status := 'expired';
  END IF;

  -- Only treat as an existing usable account if it already has a password set AND was confirmed/used.
  -- Passwordless rows created by inviteUserByEmail or stuck unconfirmed signups still need password setup.
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE lower(trim(u.email)) = lower(trim(v_inv.email))
      AND COALESCE(u.encrypted_password, '') <> ''
      AND (u.email_confirmed_at IS NOT NULL OR u.last_sign_in_at IS NOT NULL)
  ) INTO v_account_exists;

  SELECT NOT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE lower(trim(u.email)) = lower(trim(v_inv.email))
      AND COALESCE(u.encrypted_password, '') <> ''
  ) INTO v_needs_password;

  SELECT array_agg(s.full_name ORDER BY s.full_name)
  INTO v_student_names
  FROM public.students s
  WHERE s.id = ANY(v_inv.student_ids);

  RETURN jsonb_build_object(
    'valid', (v_effective_status = 'pending' AND v_academy.status = 'active'),
    'status', v_effective_status,
    'academy_name', COALESCE(NULLIF(trim(v_settings.academy_name), ''), v_academy.name),
    'academy_status', v_academy.status,
    'email', v_inv.email,
    'full_name', v_inv.full_name,
    'relationship', v_inv.relationship,
    'student_names', COALESCE(v_student_names, ARRAY[]::text[]),
    'expires_at', v_inv.expires_at,
    'account_exists', v_account_exists,
    'needs_password', v_needs_password
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inspect_client_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inspect_client_invitation(text) TO anon, authenticated;

-- Service-role-only helper used by POST /api/client/activate to distinguish
-- an invited/unconfirmed account with no usable password from a real existing confirmed user.
-- NEVER returns an ID for an account that already has a password and was confirmed or used.
CREATE OR REPLACE FUNCTION public.get_activatable_pending_user_id(p_email text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id
  FROM auth.users u
  WHERE lower(trim(u.email)) = lower(trim(COALESCE(p_email, '')))
    AND (
      COALESCE(u.encrypted_password, '') = ''
      OR (u.email_confirmed_at IS NULL AND u.last_sign_in_at IS NULL)
    )
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_activatable_pending_user_id(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_activatable_pending_user_id(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_activatable_pending_user_id(text) TO service_role;
