"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { verifyActionRole } from "@/lib/auth";
import type { ActionResult } from "@/lib/types";

const classSchema = z
  .object({
    id: z.string().uuid().optional(),
    title: z.string().trim().min(2, "El título de la clase es obligatorio."),
    class_date: z.string().min(10, "Fecha inválida."),
    start_time: z.string().min(5, "Hora de inicio inválida."),
    end_time: z.string().min(5, "Hora de finalización inválida."),
    instructor_id: z.string().uuid().optional().or(z.literal("")),
    level_code: z.string().trim().min(1, "Nivel requerido."),
    capacity: z.coerce
      .number()
      .int()
      .min(1, "El cupo mínimo es 1 alumno.")
      .max(100, "Cupo máximo 100."),
    lane_or_pool: z.string().trim().optional().or(z.literal("")),
    status: z.enum(["scheduled", "completed", "cancelled"]).default("scheduled"),
    notes: z.string().trim().optional().or(z.literal("")),
    mark_as_exception: z.boolean().optional(),
  })
  .refine((d) => d.end_time > d.start_time, {
    message: "La hora de finalización debe ser posterior a la hora de inicio.",
    path: ["end_time"],
  });

export type ClassInput = z.infer<typeof classSchema>;

export async function saveClassAction(input: ClassInput): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = classSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos de la clase.",
    };
  }

  const d = parsed.data;
  const supabase = await createClient();

  if (d.id) {
    // Verify capacity isn't lowered below current active enrollments
    const { count: enrolledCount } = await supabase
      .from("class_enrollments")
      .select("id", { count: "exact", head: true })
      .eq("class_id", d.id)
      .eq("status", "enrolled");

    if ((enrolledCount ?? 0) > d.capacity) {
      return {
        ok: false,
        error: `No puedes reducir el cupo a ${d.capacity} porque ya hay ${enrolledCount} alumnos inscritos.`,
      };
    }

    const { error } = await supabase
      .from("classes")
      .update({
        title: d.title,
        class_date: d.class_date,
        start_time: d.start_time,
        end_time: d.end_time,
        instructor_id: d.instructor_id || null,
        level_code: d.level_code,
        capacity: d.capacity,
        lane_or_pool: d.lane_or_pool || null,
        status: d.status,
        notes: d.notes || null,
        ...(d.mark_as_exception ? { is_exception: true } : {}),
      })
      .eq("id", d.id)
      .eq("academy_id", auth.ctx.academyId);

    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase.from("classes").insert({
      academy_id: auth.ctx.academyId,
      title: d.title,
      class_date: d.class_date,
      start_time: d.start_time,
      end_time: d.end_time,
      instructor_id: d.instructor_id || null,
      level_code: d.level_code,
      capacity: d.capacity,
      lane_or_pool: d.lane_or_pool || null,
      status: d.status,
      notes: d.notes || null,
      created_by: auth.ctx.userId,
    });

    if (error) return { ok: false, error: error.message };
  }

  revalidatePath("/clases");
  revalidatePath("/asistencia");
  revalidatePath("/dashboard");

  return {
    ok: true,
    message: d.id
      ? "Clase actualizada correctamente."
      : "Clase creada correctamente.",
  };
}

const recurrenceSchema = z
  .object({
    title: z.string().trim().min(2, "Nombre de la serie requerido."),
    instructor_id: z.string().uuid().optional().or(z.literal("")),
    level_code: z.string().trim().min(1, "Nivel requerido."),
    days_of_week: z
      .array(z.number().int().min(0).max(6))
      .min(1, "Selecciona al menos un día de la semana."),
    start_time: z.string().min(5, "Hora de inicio inválida."),
    end_time: z.string().min(5, "Hora de fin inválida."),
    capacity: z.coerce.number().int().min(1).max(100),
    lane_or_pool: z.string().trim().optional().or(z.literal("")),
    start_date: z.string().min(10, "Fecha inicial inválida."),
    end_date: z.string().min(10, "Fecha final inválida."),
    notes: z.string().trim().optional().or(z.literal("")),
  })
  .refine((d) => d.end_time > d.start_time, {
    message: "La hora de finalización debe ser posterior a la hora de inicio.",
  })
  .refine((d) => d.end_date >= d.start_date, {
    message: "La fecha final debe ser igual o posterior a la fecha inicial.",
  });

export type RecurrenceInput = z.infer<typeof recurrenceSchema>;

export async function createRecurrenceAndGenerateAction(
  input: RecurrenceInput
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = recurrenceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los datos de recurrencia.",
    };
  }

  const d = parsed.data;
  const supabase = await createClient();

  const { data: rule, error: ruleErr } = await supabase
    .from("class_recurrence_rules")
    .insert({
      academy_id: auth.ctx.academyId,
      title: d.title,
      instructor_id: d.instructor_id || null,
      level_code: d.level_code,
      days_of_week: d.days_of_week,
      start_time: d.start_time,
      end_time: d.end_time,
      capacity: d.capacity,
      lane_or_pool: d.lane_or_pool || null,
      start_date: d.start_date,
      end_date: d.end_date,
      notes: d.notes || null,
      created_by: auth.ctx.userId,
    })
    .select("id")
    .single();

  if (ruleErr || !rule) {
    return {
      ok: false,
      error: ruleErr?.message ?? "No se pudo crear la regla semanal.",
    };
  }

  const { data: gen, error: genErr } = await supabase.rpc(
    "generate_recurring_classes",
    { p_rule_id: rule.id }
  );

  if (genErr) return { ok: false, error: genErr.message };

  const stats = gen as {
    created: number;
    skipped_existing: number;
    skipped_conflicts: number;
  };

  revalidatePath("/clases");
  revalidatePath("/dashboard");

  return {
    ok: true,
    message: `Recurrencia creada: ${stats.created} clase(s) generada(s)${
      stats.skipped_conflicts > 0
        ? `, ${stats.skipped_conflicts} omitida(s) por conflicto de horario del instructor`
        : ""
    }.`,
  };
}

export async function regenerateRecurrenceAction(
  ruleId: string
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { data: gen, error } = await supabase.rpc("generate_recurring_classes", {
    p_rule_id: ruleId,
  });

  if (error) return { ok: false, error: error.message };

  const stats = gen as {
    created: number;
    skipped_existing: number;
    skipped_conflicts: number;
  };

  revalidatePath("/clases");
  return {
    ok: true,
    message: `Sincronización completada: ${stats.created} nueva(s), ${stats.skipped_existing} ya existente(s), ${stats.skipped_conflicts} conflicto(s).`,
  };
}

export async function enrollStudentAction(
  classId: string,
  studentId: string
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("enroll_student_in_class", {
    p_class_id: classId,
    p_student_id: studentId,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/clases");
  revalidatePath("/asistencia");
  revalidatePath("/dashboard");

  return { ok: true, message: "Alumno inscrito en la clase." };
}

export async function cancelEnrollmentAction(
  classId: string,
  studentId: string,
  reason?: string
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_class_enrollment", {
    p_class_id: classId,
    p_student_id: studentId,
    p_reason: reason ?? null,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/clases");
  revalidatePath("/asistencia");
  revalidatePath("/dashboard");

  return { ok: true, message: "Inscripción cancelada." };
}
