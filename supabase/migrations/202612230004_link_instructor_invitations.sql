-- Migration 0023: Link academy_invitations directly to instructors and auto-link instructor profile_id
-- on account creation in handle_new_user(), plus prevent duplicate profile links within an academy.

ALTER TABLE public.academy_invitations
  ADD COLUMN IF NOT EXISTS instructor_id uuid REFERENCES public.instructors(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_academy_invitations_instructor
  ON public.academy_invitations(instructor_id)
  WHERE instructor_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_instructors_academy_profile
  ON public.instructors(academy_id, profile_id)
  WHERE profile_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_name text;
  v_is_super boolean := false;
  v_must_change boolean := false;
  v_inv RECORD;
  v_first_academy uuid := NULL;
  v_first_role text := 'instructor';
  v_claimed_any boolean := false;
BEGIN
  v_email := lower(trim(COALESCE(NEW.email, '')));
  v_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(COALESCE(v_email, 'usuario'), '@', 1)
  );

  v_must_change := COALESCE((NEW.raw_app_meta_data->>'must_change_password')::boolean, false);

  IF v_email = 'negotechni@gmail.com' THEN
    v_is_super := true;
  END IF;

  INSERT INTO public.profiles (
    id, email, full_name, role, is_active, is_superadmin, platform_status, must_change_password
  )
  VALUES (
    NEW.id,
    v_email,
    v_name,
    CASE WHEN v_is_super THEN 'admin' ELSE 'instructor' END,
    v_is_super,
    v_is_super,
    'active',
    v_must_change
  )
  ON CONFLICT (id) DO NOTHING;

  IF v_is_super THEN
    INSERT INTO public.platform_audit_logs (
      actor_id, actor_email, action, target_type, target_id, target_label, reason, after_data
    )
    VALUES (
      NEW.id, v_email, 'superadmin.provisioned', 'user', NEW.id::text, v_email,
      'Aprovisionamiento inicial de superadministrador mediante Supabase Auth.',
      jsonb_build_object('email', v_email, 'is_superadmin', true, 'must_change_password', v_must_change)
    );
  END IF;

  FOR v_inv IN
    SELECT *
    FROM public.academy_invitations
    WHERE lower(email) = v_email
      AND status = 'pending'
      AND expires_at > now()
    ORDER BY created_at ASC
    FOR UPDATE
  LOOP
    INSERT INTO public.academy_memberships (academy_id, profile_id, role, status, invited_by)
    VALUES (v_inv.academy_id, NEW.id, v_inv.role, 'active', v_inv.invited_by)
    ON CONFLICT (academy_id, profile_id) DO UPDATE
      SET role = EXCLUDED.role, status = 'active', revoked_at = NULL;

    UPDATE public.academy_invitations
    SET status = 'accepted', accepted_by = NEW.id
    WHERE id = v_inv.id;

    -- Auto-link instructor record when invitation specifies instructor_id or role = 'instructor'
    IF v_inv.instructor_id IS NOT NULL THEN
      UPDATE public.instructors
      SET profile_id = NEW.id,
          email = COALESCE(NULLIF(trim(email), ''), v_email)
      WHERE id = v_inv.instructor_id
        AND academy_id = v_inv.academy_id
        AND (profile_id IS NULL OR profile_id = NEW.id);
    ELSIF v_inv.role = 'instructor' THEN
      UPDATE public.instructors
      SET profile_id = NEW.id
      WHERE id = (
        SELECT i.id
        FROM public.instructors i
        WHERE i.academy_id = v_inv.academy_id
          AND i.profile_id IS NULL
          AND lower(trim(COALESCE(i.email, ''))) = v_email
        ORDER BY i.created_at ASC
        LIMIT 1
      );
    END IF;

    IF v_first_academy IS NULL THEN
      v_first_academy := v_inv.academy_id;
      v_first_role := v_inv.role;
    END IF;
    v_claimed_any := true;

    INSERT INTO public.platform_audit_logs (
      actor_id, actor_email, action, target_type, target_id, target_label, academy_id, reason, after_data
    )
    VALUES (
      NEW.id, v_email, 'invitation.accepted', 'invitation', v_inv.id::text, v_email, v_inv.academy_id,
      'Invitación aceptada automáticamente al crear cuenta.',
      jsonb_build_object('role', v_inv.role, 'academy_id', v_inv.academy_id, 'instructor_id', v_inv.instructor_id)
    );
  END LOOP;

  IF v_claimed_any THEN
    UPDATE public.profiles
    SET active_academy_id = COALESCE(active_academy_id, v_first_academy),
        role = v_first_role,
        is_active = true
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;
