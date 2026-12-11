-- Migration 0004: Isolated Demo Data Seed & Cleanup RPCs (Admin-only, tagged with is_demo = true)

CREATE OR REPLACE FUNCTION public.seed_demo_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inst1 uuid;
  v_inst2 uuid;
  v_inst3 uuid;
  v_pkg4 uuid;
  v_pkg8 uuid;
  v_pkg12 uuid;
  v_pkg_int uuid;
  v_stu1 uuid;
  v_stu2 uuid;
  v_stu3 uuid;
  v_stu4 uuid;
  v_stu5 uuid;
  v_stu6 uuid;
  v_stu7 uuid;
  v_cls1 uuid;
  v_cls2 uuid;
  v_cls3 uuid;
  v_cls4 uuid;
  v_rule1 uuid;
  v_sp1 uuid;
  v_sp2 uuid;
  v_sp3 uuid;
  v_sp4 uuid;
  v_sp5 uuid;
  v_sp6 uuid;
  v_att1 uuid;
  v_att2 uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo un administrador puede cargar datos de demostración.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.students WHERE is_demo = true) THEN
    RETURN jsonb_build_object('seeded', false, 'message', 'Ya existen datos de demostración activos.');
  END IF;

  -- 1. Instructors
  INSERT INTO public.instructors (full_name, email, phone, specialties, availability, notes, is_active, is_demo)
  VALUES
    ('Sofía Morales [DEMO]', 'sofia.demo@academia.local', '+505 8801-1101', ARRAY['Infantil', 'Principiante', 'Seguridad acuática'], '{"lunes":"07:00-14:00","miercoles":"07:00-14:00","viernes":"07:00-14:00"}'::jsonb, 'Especialista en enseñanza infantil.', true, true)
  RETURNING id INTO v_inst1;

  INSERT INTO public.instructors (full_name, email, phone, specialties, availability, notes, is_active, is_demo)
  VALUES
    ('Carlos Mendoza [DEMO]', 'carlos.demo@academia.local', '+505 8801-1102', ARRAY['Intermedio', 'Avanzado', 'Crol y Dorso'], '{"lunes":"14:00-20:00","martes":"08:00-18:00","jueves":"08:00-18:00"}'::jsonb, 'Ex nadador universitario.', true, true)
  RETURNING id INTO v_inst2;

  INSERT INTO public.instructors (full_name, email, phone, specialties, availability, notes, is_active, is_demo)
  VALUES
    ('Valeria Ríos [DEMO]', 'valeria.demo@academia.local', '+505 8801-1103', ARRAY['Competitivo', 'Perfeccionamiento', 'Mariposa'], '{"martes":"15:00-20:00","jueves":"15:00-20:00","sabado":"08:00-13:00"}'::jsonb, 'Entrenadora de equipo juvenil.', true, true)
  RETURNING id INTO v_inst3;

  -- 2. Packages
  INSERT INTO public.packages (name, description, total_minutes, price, validity_days, is_active, is_demo)
  VALUES ('Paquete 4 Clases (4 hrs) [DEMO]', 'Ideal para iniciar 1 vez por semana.', 240, 48.00, 30, true, true)
  RETURNING id INTO v_pkg4;

  INSERT INTO public.packages (name, description, total_minutes, price, validity_days, is_active, is_demo)
  VALUES ('Paquete 8 Clases (8 hrs) [DEMO]', 'Plan mensual recomendado de 2 clases por semana.', 480, 88.00, 35, true, true)
  RETURNING id INTO v_pkg8;

  INSERT INTO public.packages (name, description, total_minutes, price, validity_days, is_active, is_demo)
  VALUES ('Paquete 12 Clases (12 hrs) [DEMO]', 'Plan intensivo de 3 clases por semana.', 720, 120.00, 45, true, true)
  RETURNING id INTO v_pkg12;

  INSERT INTO public.packages (name, description, total_minutes, price, validity_days, is_active, is_demo)
  VALUES ('Bono Libre 10 Horas [DEMO]', 'Sin fecha de vencimiento.', 600, 115.00, NULL, true, true)
  RETURNING id INTO v_pkg_int;

  -- 3. Students (including minors + guardians + 1 inactive)
  INSERT INTO public.students (full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, notes, balance_minutes, created_by, is_demo)
  VALUES ('Mateo Vargas [DEMO]', '2018-05-14', true, NULL, NULL, 'infantil', 'active', current_date - 45, 'Usa flotador en calentamiento.', 420, auth.uid(), true)
  RETURNING id INTO v_stu1;

  INSERT INTO public.guardians (student_id, full_name, relationship, phone, email, is_primary, is_demo)
  VALUES (v_stu1, 'Laura Vargas [DEMO]', 'Madre', '+505 8811-2201', 'laura.vargas.demo@correo.local', true, true);

  INSERT INTO public.students (full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, notes, balance_minutes, created_by, is_demo)
  VALUES ('Lucía Fernández [DEMO]', '2016-09-22', true, NULL, NULL, 'principiante', 'active', current_date - 30, 'Muy buen avance en respiración lateral.', 60, auth.uid(), true)
  RETURNING id INTO v_stu2;

  INSERT INTO public.guardians (student_id, full_name, relationship, phone, email, is_primary, is_demo)
  VALUES (v_stu2, 'Roberto Fernández [DEMO]', 'Padre', '+505 8811-2202', 'roberto.f.demo@correo.local', true, true);

  INSERT INTO public.students (full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, notes, balance_minutes, created_by, is_demo)
  VALUES ('Diego Castillo [DEMO]', '1995-03-11', false, 'diego.demo@correo.local', '+505 8811-2203', 'intermedio', 'active', current_date - 60, 'Objetivo: nadar 1000m continuos.', 360, auth.uid(), true)
  RETURNING id INTO v_stu3;

  INSERT INTO public.students (full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, notes, balance_minutes, created_by, is_demo)
  VALUES ('Camila Herrera [DEMO]', '1999-11-02', false, 'camila.demo@correo.local', '+505 8811-2204', 'avanzado', 'active', current_date - 90, 'Preparando travesía en aguas abiertas.', 60, auth.uid(), true)
  RETURNING id INTO v_stu4;

  INSERT INTO public.students (full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, notes, balance_minutes, created_by, is_demo)
  VALUES ('Sebastián Cruz [DEMO]', '2012-07-19', true, NULL, NULL, 'competitivo', 'active', current_date - 120, 'Entrenamiento juvenil.', 600, auth.uid(), true)
  RETURNING id INTO v_stu5;

  INSERT INTO public.guardians (student_id, full_name, relationship, phone, email, is_primary, is_demo)
  VALUES (v_stu5, 'Patricia Cruz [DEMO]', 'Madre', '+505 8811-2205', 'patricia.cruz.demo@correo.local', true, true);

  INSERT INTO public.students (full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, notes, balance_minutes, created_by, is_demo)
  VALUES ('Andrea Solís [DEMO]', '1988-01-25', false, 'andrea.demo@correo.local', '+505 8811-2206', 'principiante', 'active', current_date - 20, 'Prefiere horario matutino.', 180, auth.uid(), true)
  RETURNING id INTO v_stu6;

  INSERT INTO public.students (full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, notes, balance_minutes, created_by, is_demo)
  VALUES ('Jorge Navas [DEMO]', '1990-06-10', false, 'jorge.demo@correo.local', '+505 8811-2207', 'intermedio', 'inactive', current_date - 150, 'Pausa temporal por viaje laboral.', 0, auth.uid(), true)
  RETURNING id INTO v_stu7;

  -- 4. Assigned Packages (including expiring soon!)
  INSERT INTO public.student_packages (student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_stu1, v_pkg8, 'Paquete 8 Clases (8 hrs) [DEMO]', 480, 420, 88.00, now() - interval '10 days', current_date + 25, 'active', auth.uid(), true)
  RETURNING id INTO v_sp1;

  INSERT INTO public.student_packages (student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_stu2, v_pkg4, 'Paquete 4 Clases (4 hrs) [DEMO]', 240, 60, 48.00, now() - interval '25 days', current_date + 4, 'active', auth.uid(), true)
  RETURNING id INTO v_sp2;

  INSERT INTO public.student_packages (student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_stu3, v_pkg8, 'Paquete 8 Clases (8 hrs) [DEMO]', 480, 360, 88.00, now() - interval '12 days', current_date + 22, 'active', auth.uid(), true)
  RETURNING id INTO v_sp3;

  INSERT INTO public.student_packages (student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_stu4, v_pkg4, 'Paquete 4 Clases (4 hrs) [DEMO]', 240, 60, 48.00, now() - interval '27 days', current_date + 3, 'active', auth.uid(), true)
  RETURNING id INTO v_sp4;

  INSERT INTO public.student_packages (student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_stu5, v_pkg12, 'Paquete 12 Clases (12 hrs) [DEMO]', 720, 600, 120.00, now() - interval '8 days', current_date + 37, 'active', auth.uid(), true)
  RETURNING id INTO v_sp5;

  INSERT INTO public.student_packages (student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_stu6, v_pkg4, 'Paquete 4 Clases (4 hrs) [DEMO]', 240, 180, 48.00, now() - interval '6 days', current_date + 24, 'active', auth.uid(), true)
  RETURNING id INTO v_sp6;

  -- 5. Payments
  INSERT INTO public.payments (student_id, student_package_id, amount, currency, payment_date, payment_method, status, reference, notes, recorded_by, is_demo)
  VALUES
    (v_stu1, v_sp1, 88.00, 'USD', current_date - 10, 'Transferencia', 'paid', 'TRF-DEMO-001', 'Pago mensual Mateo', auth.uid(), true),
    (v_stu2, v_sp2, 48.00, 'USD', current_date - 25, 'Efectivo', 'paid', 'REC-DEMO-002', 'Pago paquete 4 clases', auth.uid(), true),
    (v_stu3, v_sp3, 88.00, 'USD', current_date - 12, 'Tarjeta', 'paid', 'POS-DEMO-003', 'Pago mensual Diego', auth.uid(), true),
    (v_stu4, v_sp4, 48.00, 'USD', current_date - 27, 'Transferencia', 'paid', 'TRF-DEMO-004', 'Pago paquete Camila', auth.uid(), true),
    (v_stu5, v_sp5, 120.00, 'USD', current_date - 8, 'Transferencia', 'paid', 'TRF-DEMO-005', 'Plan competitivo mensual', auth.uid(), true),
    (v_stu6, v_sp6, 48.00, 'USD', current_date - 6, 'Efectivo', 'pending', 'REC-DEMO-006', 'Pendiente confirmar depósito', auth.uid(), true);

  -- 6. Recurrence rule + Today's & upcoming classes
  INSERT INTO public.class_recurrence_rules (title, instructor_id, level_code, days_of_week, start_time, end_time, capacity, lane_or_pool, start_date, end_date, notes, created_by, is_demo)
  VALUES ('Natación Infantil Matutina [DEMO]', v_inst1, 'infantil', ARRAY[1, 3, 5]::smallint[], '08:00', '09:00', 6, 'Piscina Enseñanza', current_date, current_date + 21, 'Grupo regular L-M-V', auth.uid(), true)
  RETURNING id INTO v_rule1;

  INSERT INTO public.classes (title, class_date, start_time, end_time, instructor_id, level_code, capacity, lane_or_pool, status, notes, created_by, is_demo)
  VALUES ('Natación Infantil y Principiantes [DEMO]', current_date, '09:00', '10:00', v_inst1, 'principiante', 6, 'Carril 1-2', 'scheduled', 'Sesión de hoy mañana', auth.uid(), true)
  RETURNING id INTO v_cls1;

  INSERT INTO public.classes (title, class_date, start_time, end_time, instructor_id, level_code, capacity, lane_or_pool, status, notes, created_by, is_demo)
  VALUES ('Técnica Intermedia y Avanzada [DEMO]', current_date, '17:00', '18:00', v_inst2, 'intermedio', 8, 'Carril 3-4', 'scheduled', 'Sesión vespertina de hoy', auth.uid(), true)
  RETURNING id INTO v_cls2;

  INSERT INTO public.classes (title, class_date, start_time, end_time, instructor_id, level_code, capacity, lane_or_pool, status, notes, created_by, is_demo)
  VALUES ('Entrenamiento Competitivo [DEMO]', current_date + 1, '16:30', '18:00', v_inst3, 'competitivo', 6, 'Carril 5', 'scheduled', 'Sesión de 90 minutos', auth.uid(), true)
  RETURNING id INTO v_cls3;

  INSERT INTO public.classes (title, class_date, start_time, end_time, instructor_id, level_code, capacity, lane_or_pool, status, notes, created_by, is_demo)
  VALUES ('Principiantes Adultos [DEMO]', current_date + 2, '07:30', '08:30', v_inst2, 'principiante', 6, 'Carril 1', 'scheduled', 'Clase matutina', auth.uid(), true)
  RETURNING id INTO v_cls4;

  -- 7. Enrollments
  INSERT INTO public.class_enrollments (class_id, student_id, status, enrolled_by, is_demo)
  VALUES
    (v_cls1, v_stu1, 'enrolled', auth.uid(), true),
    (v_cls1, v_stu2, 'enrolled', auth.uid(), true),
    (v_cls1, v_stu6, 'enrolled', auth.uid(), true),
    (v_cls2, v_stu3, 'enrolled', auth.uid(), true),
    (v_cls2, v_stu4, 'enrolled', auth.uid(), true),
    (v_cls3, v_stu5, 'enrolled', auth.uid(), true),
    (v_cls3, v_stu4, 'enrolled', auth.uid(), true),
    (v_cls4, v_stu6, 'enrolled', auth.uid(), true);

  -- 8. Sample attendances for today's morning class
  INSERT INTO public.attendances (class_id, student_id, status, consumed_minutes, charged_minutes, notes, recorded_by, is_demo)
  VALUES (v_cls1, v_stu1, 'present', 60, 60, 'Excelente participación en clase', auth.uid(), true)
  RETURNING id INTO v_att1;

  INSERT INTO public.attendances (class_id, student_id, status, consumed_minutes, charged_minutes, notes, recorded_by, is_demo)
  VALUES (v_cls1, v_stu2, 'late', 60, 60, 'Llegó 10 minutos tarde', auth.uid(), true)
  RETURNING id INTO v_att2;

  -- 9. Immutable ledger entries matching balances
  INSERT INTO public.balance_movements (student_id, student_package_id, attendance_id, movement_type, delta_minutes, balance_after_minutes, reason, recorded_by, is_demo, created_at)
  VALUES
    (v_stu1, v_sp1, NULL, 'purchase_assignment', 480, 480, 'Asignación de paquete: Paquete 8 Clases (8 hrs) [DEMO]', auth.uid(), true, now() - interval '10 days'),
    (v_stu1, v_sp1, v_att1, 'consumption', -60, 420, 'Asistencia (Presente) - Natación Infantil y Principiantes [DEMO]', auth.uid(), true, now() - interval '1 hour'),
    (v_stu2, v_sp2, NULL, 'purchase_assignment', 240, 240, 'Asignación de paquete: Paquete 4 Clases (4 hrs) [DEMO]', auth.uid(), true, now() - interval '25 days'),
    (v_stu2, v_sp2, NULL, 'consumption', -120, 120, 'Asistencias previas acumuladas [DEMO]', auth.uid(), true, now() - interval '8 days'),
    (v_stu2, v_sp2, v_att2, 'consumption', -60, 60, 'Asistencia (Tarde) - Natación Infantil y Principiantes [DEMO]', auth.uid(), true, now() - interval '1 hour'),
    (v_stu3, v_sp3, NULL, 'purchase_assignment', 480, 480, 'Asignación de paquete: Paquete 8 Clases (8 hrs) [DEMO]', auth.uid(), true, now() - interval '12 days'),
    (v_stu3, v_sp3, NULL, 'consumption', -120, 360, 'Asistencias previas acumuladas [DEMO]', auth.uid(), true, now() - interval '3 days'),
    (v_stu4, v_sp4, NULL, 'purchase_assignment', 240, 240, 'Asignación de paquete: Paquete 4 Clases (4 hrs) [DEMO]', auth.uid(), true, now() - interval '27 days'),
    (v_stu4, v_sp4, NULL, 'consumption', -180, 60, 'Asistencias previas acumuladas [DEMO]', auth.uid(), true, now() - interval '2 days'),
    (v_stu5, v_sp5, NULL, 'purchase_assignment', 720, 720, 'Asignación de paquete: Paquete 12 Clases (12 hrs) [DEMO]', auth.uid(), true, now() - interval '8 days'),
    (v_stu5, v_sp5, NULL, 'consumption', -120, 600, 'Asistencias previas acumuladas [DEMO]', auth.uid(), true, now() - interval '2 days'),
    (v_stu6, v_sp6, NULL, 'purchase_assignment', 240, 240, 'Asignación de paquete: Paquete 4 Clases (4 hrs) [DEMO]', auth.uid(), true, now() - interval '6 days'),
    (v_stu6, v_sp6, NULL, 'consumption', -60, 180, 'Asistencia previa [DEMO]', auth.uid(), true, now() - interval '1 day');

  RETURN jsonb_build_object(
    'seeded', true,
    'message', 'Datos de demostración cargados correctamente. Todos los registros de prueba están marcados con [DEMO].'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.clear_demo_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo un administrador puede eliminar datos de demostración.';
  END IF;

  PERFORM set_config('app.allow_demo_cleanup', 'true', true);

  DELETE FROM public.balance_movements WHERE is_demo = true;
  DELETE FROM public.attendances WHERE is_demo = true;
  DELETE FROM public.class_enrollments WHERE is_demo = true;
  DELETE FROM public.payments WHERE is_demo = true;
  DELETE FROM public.student_packages WHERE is_demo = true;
  DELETE FROM public.classes WHERE is_demo = true;
  DELETE FROM public.class_recurrence_rules WHERE is_demo = true;
  DELETE FROM public.guardians WHERE is_demo = true;
  DELETE FROM public.students WHERE is_demo = true;
  DELETE FROM public.packages WHERE is_demo = true;
  DELETE FROM public.instructors WHERE is_demo = true;

  RETURN jsonb_build_object(
    'cleared', true,
    'message', 'Todos los datos de demostración fueron eliminados sin afectar los datos reales.'
  );
END;
$$;
