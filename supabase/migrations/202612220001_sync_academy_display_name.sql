-- Migration 0019: Keep academies.name synced with academy_settings.academy_name
-- and return the effective academy display name in public invitation/request RPCs.

CREATE OR REPLACE FUNCTION public.sync_academy_name_from_settings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.academy_name IS NOT NULL
     AND length(trim(NEW.academy_name)) >= 2
     AND NEW.academy_name IS DISTINCT FROM OLD.academy_name THEN
    UPDATE public.academies
    SET name = trim(NEW.academy_name)
    WHERE id = NEW.academy_id
      AND name IS DISTINCT FROM trim(NEW.academy_name);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_academy_name_from_settings ON public.academy_settings;
CREATE TRIGGER trg_sync_academy_name_from_settings
  AFTER UPDATE OF academy_name ON public.academy_settings
  FOR EACH ROW EXECUTE FUNCTION public.sync_academy_name_from_settings();

-- Backfill existing academies where settings already has a customized name
UPDATE public.academies a
SET name = trim(s.academy_name)
FROM public.academy_settings s
WHERE s.academy_id = a.id
  AND s.academy_name IS NOT NULL
  AND length(trim(s.academy_name)) >= 2
  AND a.name IS DISTINCT FROM trim(s.academy_name);

-- Ensure get_public_academy_by_slug always returns the effective academy display name
CREATE OR REPLACE FUNCTION public.get_public_academy_by_slug(p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', a.id,
    'name', COALESCE(NULLIF(trim(s.academy_name), ''), a.name),
    'slug', a.slug,
    'timezone', COALESCE(NULLIF(trim(s.timezone), ''), a.timezone),
    'cancellation_notice_hours', COALESCE(s.cancellation_notice_hours, 24),
    'cancellation_policy_notes', s.cancellation_policy_notes,
    'swimming_levels', COALESCE(s.swimming_levels, '[]'::jsonb)
  )
  FROM public.academies a
  LEFT JOIN public.academy_settings s ON s.academy_id = a.id
  WHERE lower(a.slug) = lower(trim(p_slug))
    AND a.status = 'active'
  LIMIT 1;
$$;
