-- Migration 0016:
-- 1. Fix ambiguous "id" column in client_list_available_classes() so clients see all scheduled academy classes.
-- 2. Allow indefinite weekly recurrences (class_recurrence_rules.end_date IS NULL) with rolling 90-day generation.
-- 3. Add update_recurring_class_series() RPC to edit a single occurrence, this & following, or all scheduled classes at once.

-- 1) Allow end_date to be NULL (indefinite weekly recurrence)
ALTER TABLE public.class_recurrence_rules
  ALTER COLUMN end_date DROP NOT NULL;

DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.class_recurrence_rules'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%end_date%'
  LOOP
    EXECUTE format('ALTER TABLE public.class_recurrence_rules DROP CONSTRAINT %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.class_recurrence_rules
  ADD CONSTRAINT class_recurrence_rules_end_date_check
  CHECK (end_date IS NULL OR end_date >= start_date);

-- 2) Internal helper to materialize classes for a recurrence rule (supports end_date IS NULL via rolling horizon)
CREATE OR REPLACE FUNCTION public._materialize_recurrence_rule(
  p_rule public.class_recurrence_rules,
  p_horizon_days integer DEFAULT 90,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_effective_end date;
  v_day date;
  v_dow smallint;
  v_created integer := 0;
  v_skipped_existing integer := 0;
  v_skipped_conflicts integer := 0;
BEGIN
  IF NOT p_rule.is_active THEN
    RETURN jsonb_build_object(
      'created', 0,
      'skipped_existing', 0,
      'skipped_conflicts', 0,
      'generated_until', p_rule.end_date
    );
  END IF;

  IF p_rule.end_date IS NULL THEN
    v_effective_end := GREATEST(p_rule.start_date, current_date)
      + GREATEST(14, LEAST(COALESCE(p_horizon_days, 90), 365));
  ELSE
    v_effective_end := p_rule.end_date;
  END IF;

  v_day := p_rule.start_date;
  WHILE v_day <= v_effective_end LOOP
    v_dow := EXTRACT(DOW FROM v_day)::smallint;
    IF v_dow = ANY(p_rule.days_of_week) THEN
      -- Check by (recurrence_rule_id, class_date) so an edited single-day exception is never duplicated
      IF EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.recurrence_rule_id = p_rule.id
          AND c.class_date = v_day
      ) THEN
        v_skipped_existing := v_skipped_existing + 1;
      ELSIF p_rule.instructor_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.academy_id = p_rule.academy_id
          AND c.instructor_id = p_rule.instructor_id
          AND c.class_date = v_day
          AND c.status <> 'cancelled'
          AND p_rule.start_time < c.end_time
          AND p_rule.end_time > c.start_time
      ) THEN
        v_skipped_conflicts := v_skipped_conflicts + 1;
      ELSE
        INSERT INTO public.classes (
          academy_id, recurrence_rule_id, title, class_date, start_time, end_time,
          instructor_id, level_code, capacity, lane_or_pool, status, notes, created_by, is_demo
        )
        VALUES (
          p_rule.academy_id, p_rule.id, p_rule.title, v_day, p_rule.start_time, p_rule.end_time,
          p_rule.instructor_id, p_rule.level_code, p_rule.capacity, p_rule.lane_or_pool, 'scheduled',
          p_rule.notes, COALESCE(p_actor_id, p_rule.created_by), p_rule.is_demo
        )
        ON CONFLICT DO NOTHING;
        v_created := v_created + 1;
      END IF;
    END IF;
    v_day := v_day + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'created', v_created,
    'skipped_existing', v_skipped_existing,
    'skipped_conflicts', v_skipped_conflicts,
    'generated_until', v_effective_end
  );
END;
$$;

REVOKE ALL ON FUNCTION public._materialize_recurrence_rule(public.class_recurrence_rules, integer, uuid) FROM PUBLIC, anon, authenticated;

-- 3) Update public generate_recurring_classes() to support indefinite rules
CREATE OR REPLACE FUNCTION public.generate_recurring_classes(
  p_rule_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_rule public.class_recurrence_rules%ROWTYPE;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para generar clases recurrentes en esta academia.';
  END IF;

  SELECT * INTO v_rule
  FROM public.class_recurrence_rules r
  WHERE r.id = p_rule_id AND r.academy_id = v_academy_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Regla de recurrencia no encontrada en esta academia.';
  END IF;

  RETURN public._materialize_recurrence_rule(v_rule, 90, auth.uid());
END;
$$;

-- 4) Helper RPC for staff to keep indefinite series topped up automatically
CREATE OR REPLACE FUNCTION public.extend_indefinite_recurrences(
  p_horizon_days integer DEFAULT 90
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_rule public.class_recurrence_rules%ROWTYPE;
  v_res jsonb;
  v_total_created integer := 0;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_active_staff() THEN
    RETURN jsonb_build_object('created', 0);
  END IF;

  FOR v_rule IN
    SELECT * FROM public.class_recurrence_rules r
    WHERE r.academy_id = v_academy_id
      AND r.is_active = true
      AND r.end_date IS NULL
  LOOP
    v_res := public._materialize_recurrence_rule(v_rule, p_horizon_days, auth.uid());
    v_total_created := v_total_created + COALESCE((v_res->>'created')::integer, 0);
  END LOOP;

  RETURN jsonb_build_object('created', v_total_created);
END;
$$;

-- 5) Atomic RPC to edit an entire recurring series OR this & following occurrences in one operation
CREATE OR REPLACE FUNCTION public.update_recurring_class_series(
  p_rule_id uuid,
  p_scope text, -- 'all_scheduled' | 'this_and_following'
  p_from_date date DEFAULT NULL,
  p_title text DEFAULT NULL,
  p_start_time time DEFAULT NULL,
  p_end_time time DEFAULT NULL,
  p_instructor_id uuid DEFAULT NULL,
  p_clear_instructor boolean DEFAULT false,
  p_level_code text DEFAULT NULL,
  p_capacity integer DEFAULT NULL,
  p_lane_or_pool text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_status text DEFAULT NULL, -- 'scheduled' | 'cancelled'
  p_days_of_week smallint[] DEFAULT NULL,
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_is_indefinite boolean DEFAULT NULL,
  p_include_exceptions boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_rule public.class_recurrence_rules%ROWTYPE;
  v_new_title text;
  v_new_start_time time;
  v_new_end_time time;
  v_new_instructor_id uuid;
  v_new_level text;
  v_new_capacity integer;
  v_new_lane text;
  v_new_notes text;
  v_new_days smallint[];
  v_new_start_date date;
  v_new_end_date date;
  v_new_status text;
  v_cutoff_date date;
  v_max_enrolled integer := 0;
  v_updated_count integer := 0;
  v_removed_empty integer := 0;
  v_gen_stats jsonb := jsonb_build_object('created', 0, 'skipped_existing', 0, 'skipped_conflicts', 0);
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para editar series recurrentes en esta academia.';
  END IF;

  IF p_scope NOT IN ('all_scheduled', 'this_and_following') THEN
    RAISE EXCEPTION 'Alcance de edición inválido.';
  END IF;

  SELECT * INTO v_rule
  FROM public.class_recurrence_rules r
  WHERE r.id = p_rule_id AND r.academy_id = v_academy_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Serie recurrente no encontrada en esta academia.';
  END IF;

  v_new_title := COALESCE(NULLIF(trim(COALESCE(p_title, '')), ''), v_rule.title);
  v_new_start_time := COALESCE(p_start_time, v_rule.start_time);
  v_new_end_time := COALESCE(p_end_time, v_rule.end_time);
  v_new_instructor_id := CASE
    WHEN p_clear_instructor THEN NULL
    WHEN p_instructor_id IS NOT NULL THEN p_instructor_id
    ELSE v_rule.instructor_id
  END;
  v_new_level := COALESCE(NULLIF(trim(COALESCE(p_level_code, '')), ''), v_rule.level_code);
  v_new_capacity := COALESCE(p_capacity, v_rule.capacity);
  v_new_lane := CASE WHEN p_lane_or_pool IS NULL THEN v_rule.lane_or_pool ELSE NULLIF(trim(p_lane_or_pool), '') END;
  v_new_notes := CASE WHEN p_notes IS NULL THEN v_rule.notes ELSE NULLIF(trim(p_notes), '') END;
  v_new_days := COALESCE(p_days_of_week, v_rule.days_of_week);
  v_new_start_date := COALESCE(p_start_date, v_rule.start_date);
  v_new_end_date := CASE
    WHEN p_is_indefinite IS TRUE THEN NULL
    WHEN p_is_indefinite IS FALSE THEN COALESCE(p_end_date, v_rule.end_date, v_new_start_date + 28)
    WHEN p_end_date IS NOT NULL THEN p_end_date
    ELSE v_rule.end_date
  END;
  v_new_status := COALESCE(NULLIF(trim(COALESCE(p_status, '')), ''), 'scheduled');

  IF v_new_end_time <= v_new_start_time THEN
    RAISE EXCEPTION 'La hora de finalización debe ser posterior a la hora de inicio.';
  END IF;
  IF v_new_capacity < 1 OR v_new_capacity > 100 THEN
    RAISE EXCEPTION 'El cupo debe estar entre 1 y 100 alumnos.';
  END IF;
  IF array_length(v_new_days, 1) IS NULL OR array_length(v_new_days, 1) = 0 THEN
    RAISE EXCEPTION 'Selecciona al menos un día de la semana.';
  END IF;
  IF v_new_end_date IS NOT NULL AND v_new_end_date < v_new_start_date THEN
    RAISE EXCEPTION 'La fecha final debe ser igual o posterior a la fecha inicial.';
  END IF;
  IF v_new_status NOT IN ('scheduled', 'cancelled') THEN
    RAISE EXCEPTION 'Solo se permite estado Programada o Cancelada en ediciones de serie.';
  END IF;

  v_cutoff_date := CASE
    WHEN p_scope = 'this_and_following' THEN COALESCE(p_from_date, current_date)
    ELSE NULL
  END;

  -- Verify capacity does not undercut currently enrolled students in affected scheduled classes
  SELECT COALESCE(max(cnt), 0) INTO v_max_enrolled
  FROM (
    SELECT count(ce.id) AS cnt
    FROM public.classes c
    LEFT JOIN public.class_enrollments ce
      ON ce.class_id = c.id AND ce.status = 'enrolled'
    WHERE c.recurrence_rule_id = p_rule_id
      AND c.academy_id = v_academy_id
      AND c.status = 'scheduled'
      AND (v_cutoff_date IS NULL OR c.class_date >= v_cutoff_date)
      AND (p_include_exceptions OR c.is_exception = false)
    GROUP BY c.id
  ) sub;

  IF v_max_enrolled > v_new_capacity THEN
    RAISE EXCEPTION 'No puedes reducir el cupo a % porque al menos una clase de la serie ya tiene % alumno(s) inscrito(s).', v_new_capacity, v_max_enrolled;
  END IF;

  -- Update the parent recurrence rule
  UPDATE public.class_recurrence_rules
  SET title = v_new_title,
      instructor_id = v_new_instructor_id,
      level_code = v_new_level,
      days_of_week = v_new_days,
      start_time = v_new_start_time,
      end_time = v_new_end_time,
      capacity = v_new_capacity,
      lane_or_pool = v_new_lane,
      start_date = v_new_start_date,
      end_date = v_new_end_date,
      notes = v_new_notes,
      is_active = CASE WHEN v_new_status = 'cancelled' THEN false ELSE is_active END
  WHERE id = p_rule_id
  RETURNING * INTO v_rule;

  -- Update affected scheduled classes in bulk
  UPDATE public.classes c
  SET title = v_new_title,
      start_time = v_new_start_time,
      end_time = v_new_end_time,
      instructor_id = v_new_instructor_id,
      level_code = v_new_level,
      capacity = v_new_capacity,
      lane_or_pool = v_new_lane,
      notes = v_new_notes,
      status = v_new_status,
      is_exception = CASE WHEN p_include_exceptions THEN false ELSE c.is_exception END
  WHERE c.recurrence_rule_id = p_rule_id
    AND c.academy_id = v_academy_id
    AND c.status = 'scheduled'
    AND (v_cutoff_date IS NULL OR c.class_date >= v_cutoff_date)
    AND (p_include_exceptions OR c.is_exception = false);

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;

  -- If schedule days or date bounds changed, safely remove ONLY future empty classes outside the new pattern
  IF v_new_status = 'scheduled' AND (
    p_days_of_week IS NOT NULL OR p_start_date IS NOT NULL OR p_end_date IS NOT NULL OR p_is_indefinite IS NOT NULL
  ) THEN
    DELETE FROM public.classes c
    WHERE c.recurrence_rule_id = p_rule_id
      AND c.academy_id = v_academy_id
      AND c.status = 'scheduled'
      AND c.class_date >= COALESCE(v_cutoff_date, current_date)
      AND (p_include_exceptions OR c.is_exception = false)
      AND (
        NOT (EXTRACT(DOW FROM c.class_date)::smallint = ANY(v_new_days))
        OR c.class_date < v_new_start_date
        OR (v_new_end_date IS NOT NULL AND c.class_date > v_new_end_date)
      )
      AND NOT EXISTS (SELECT 1 FROM public.class_enrollments ce WHERE ce.class_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM public.attendances a WHERE a.class_id = c.id);

    GET DIAGNOSTICS v_removed_empty = ROW_COUNT;

    -- Materialize any newly added days or extended horizon without duplicates
    v_gen_stats := public._materialize_recurrence_rule(v_rule, 90, auth.uid());
  END IF;

  RETURN jsonb_build_object(
    'updated_classes', v_updated_count,
    'removed_empty_classes', v_removed_empty,
    'created_classes', COALESCE((v_gen_stats->>'created')::integer, 0),
    'skipped_conflicts', COALESCE((v_gen_stats->>'skipped_conflicts')::integer, 0),
    'is_indefinite', (v_rule.end_date IS NULL)
  );
END;
$$;

-- 6) FIX client_list_available_classes(): resolve ambiguous "id" column + auto-extend indefinite series
CREATE OR REPLACE FUNCTION public.client_list_available_classes(
  p_student_id uuid,
  p_from_date date DEFAULT current_date,
  p_to_date date DEFAULT (current_date + 60)
)
RETURNS TABLE (
  id uuid,
  title text,
  class_date date,
  start_time time,
  end_time time,
  duration_minutes integer,
  level_code text,
  capacity integer,
  lane_or_pool text,
  instructor_name text,
  enrolled_count bigint,
  waitlist_count bigint,
  my_status text,
  my_waitlist_position integer,
  can_cancel_on_time boolean,
  cancel_deadline timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_student public.students%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
  v_rule public.class_recurrence_rules%ROWTYPE;
  v_tz text;
BEGIN
  IF NOT public.is_linked_client_of_student(p_student_id) THEN
    RAISE EXCEPTION 'No tienes permiso para consultar clases de este perfil.';
  END IF;

  SELECT s.* INTO v_student
  FROM public.students s
  WHERE s.id = p_student_id;

  SELECT st.* INTO v_settings
  FROM public.academy_settings st
  WHERE st.academy_id = v_student.academy_id;

  v_tz := public.safe_academy_timezone(v_settings.timezone);

  -- Keep active indefinite series materialized ahead so clients always see upcoming classes
  FOR v_rule IN
    SELECT r.* FROM public.class_recurrence_rules r
    WHERE r.academy_id = v_student.academy_id
      AND r.is_active = true
      AND r.end_date IS NULL
  LOOP
    PERFORM public._materialize_recurrence_rule(v_rule, 90, NULL);
  END LOOP;

  RETURN QUERY
  SELECT
    c.id,
    c.title,
    c.class_date,
    c.start_time,
    c.end_time,
    c.duration_minutes,
    c.level_code,
    c.capacity,
    c.lane_or_pool,
    i.full_name AS instructor_name,
    (SELECT count(*) FROM public.class_enrollments ce WHERE ce.class_id = c.id AND ce.status = 'enrolled') AS enrolled_count,
    (SELECT count(*) FROM public.class_enrollments ce WHERE ce.class_id = c.id AND ce.status = 'waitlisted') AS waitlist_count,
    (SELECT ce.status FROM public.class_enrollments ce WHERE ce.class_id = c.id AND ce.student_id = p_student_id LIMIT 1) AS my_status,
    (SELECT ce.waitlist_position FROM public.class_enrollments ce WHERE ce.class_id = c.id AND ce.student_id = p_student_id LIMIT 1) AS my_waitlist_position,
    (now() <= (((c.class_date + c.start_time) AT TIME ZONE v_tz) - make_interval(hours => COALESCE(v_settings.cancellation_notice_hours, 24)))) AS can_cancel_on_time,
    (((c.class_date + c.start_time) AT TIME ZONE v_tz) - make_interval(hours => COALESCE(v_settings.cancellation_notice_hours, 24))) AS cancel_deadline
  FROM public.classes c
  LEFT JOIN public.instructors i ON i.id = c.instructor_id
  WHERE c.academy_id = v_student.academy_id
    AND c.status = 'scheduled'
    AND c.class_date BETWEEN p_from_date AND p_to_date
  ORDER BY c.class_date ASC, c.start_time ASC;
END;
$$;

-- Harden EXECUTE grants on new/updated RPCs
REVOKE ALL ON FUNCTION public.extend_indefinite_recurrences(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.extend_indefinite_recurrences(integer) TO authenticated;

REVOKE ALL ON FUNCTION public.update_recurring_class_series(
  uuid, text, date, text, time, time, uuid, boolean, text, integer, text, text, text, smallint[], date, date, boolean, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_recurring_class_series(
  uuid, text, date, text, time, time, uuid, boolean, text, integer, text, text, text, smallint[], date, date, boolean, boolean
) TO authenticated;

REVOKE ALL ON FUNCTION public.client_list_available_classes(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.client_list_available_classes(uuid, date, date) TO authenticated;
