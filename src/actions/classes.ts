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
  revalidatePath("/portal");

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
    is_indefinite: z.boolean().default(false),
    end_date: z.string().optional().nullable(),
    notes: z.string().trim().optional().or(z.literal("")),
  })
  .refine((d) => d.end_time > d.start_time, {
    message: "La hora de finalización debe ser posterior a la hora de inicio.",
  })
  .refine(
    (d) =>
      d.is_indefinite ||
      (Boolean(d.end_date) && (d.end_date as string) >= d.start_date),
    {
      message:
        "Indica una fecha final igual o posterior a la inicial, o marca la serie como sin fecha límite.",
    }
  );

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
      end_date: d.is_indefinite ? null : d.end_date || null,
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
    generated_until?: string | null;
  };

  revalidatePath("/clases");
  revalidatePath("/dashboard");
  revalidatePath("/portal");

  return {
    ok: true,
    message: `Recurrencia ${d.is_indefinite ? "indefinida " : ""}creada: ${
      stats.created
    } clase(s) generada(s)${
      d.is_indefinite ? " (próximos 90 días, se extiende automáticamente)" : ""
    }${
      stats.skipped_conflicts > 0
        ? `, ${stats.skipped_conflicts} omitida(s) por conflicto de horario del instructor`
        : ""
    }.`,
  };
}

const updateSeriesSchema = z
  .object({
    rule_id: z.string().uuid(),
    scope: z.enum(["all_scheduled", "this_and_following"]),
    from_date: z.string().optional().nullable(),
    title: z.string().trim().min(2, "Título obligatorio."),
    start_time: z.string().min(5, "Hora de inicio inválida."),
    end_time: z.string().min(5, "Hora de finalización inválida."),
    instructor_id: z.string().uuid().optional().or(z.literal("")),
    level_code: z.string().trim().min(1, "Nivel requerido."),
    capacity: z.coerce.number().int().min(1).max(100),
    lane_or_pool: z.string().trim().optional().or(z.literal("")),
    notes: z.string().trim().optional().or(z.literal("")),
    status: z.enum(["scheduled", "cancelled"]).default("scheduled"),
    days_of_week: z.array(z.number().int().min(0).max(6)).min(1).optional(),
    start_date: z.string().optional().nullable(),
    end_date: z.string().optional().nullable(),
    is_indefinite: z.boolean().optional().nullable(),
    include_exceptions: z.boolean().default(false),
  })
  .refine((d) => d.end_time > d.start_time, {
    message: "La hora de finalización debe ser posterior a la hora de inicio.",
  });

export type UpdateRecurrenceSeriesInput = z.infer<typeof updateSeriesSchema>;

export async function updateRecurrenceSeriesAction(
  input: UpdateRecurrenceSeriesInput
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = updateSeriesSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los datos de la serie.",
    };
  }

  const d = parsed.data;
  if (
    d.is_indefinite === false &&
    d.start_date &&
    d.end_date &&
    d.end_date < d.start_date
  ) {
    return {
      ok: false,
      error: "La fecha final debe ser igual o posterior a la fecha inicial.",
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_recurring_class_series", {
    p_rule_id: d.rule_id,
    p_scope: d.scope,
    p_from_date: d.from_date || null,
    p_title: d.title,
    p_start_time: d.start_time,
    p_end_time: d.end_time,
    p_instructor_id: d.instructor_id || null,
    p_clear_instructor: !d.instructor_id,
    p_level_code: d.level_code,
    p_capacity: d.capacity,
    p_lane_or_pool: d.lane_or_pool ?? "",
    p_notes: d.notes ?? "",
    p_status: d.status,
    p_days_of_week: d.days_of_week ?? null,
    p_start_date: d.start_date || null,
    p_end_date: d.is_indefinite ? null : d.end_date || null,
    p_is_indefinite:
      d.is_indefinite === undefined ? null : d.is_indefinite,
    p_include_exceptions: d.include_exceptions,
  });

  if (error) return { ok: false, error: error.message };

  const res = data as {
    updated_classes: number;
    removed_empty_classes: number;
    created_classes: number;
    skipped_conflicts: number;
  };

  revalidatePath("/clases");
  revalidatePath("/asistencia");
  revalidatePath("/dashboard");
  revalidatePath("/portal");

  const extras: string[] = [];
  if (res.created_classes > 0)
    extras.push(`${res.created_classes} nueva(s) generada(s)`);
  if (res.removed_empty_classes > 0)
    extras.push(`${res.removed_empty_classes} sin inscritos retirada(s)`);
  if (res.skipped_conflicts > 0)
    extras.push(`${res.skipped_conflicts} omitida(s) por conflicto`);

  return {
    ok: true,
    message: `Serie actualizada: ${res.updated_classes} clase(s) programada(s) modificada(s)${
      extras.length > 0 ? ` (${extras.join(", ")})` : ""
    }.`,
  };
}

export async function toggleRecurrenceActiveAction(
  ruleId: string,
  isActive: boolean
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase
    .from("class_recurrence_rules")
    .update({ is_active: isActive })
    .eq("id", ruleId)
    .eq("academy_id", auth.ctx.academyId);

  if (error) return { ok: false, error: error.message };

  if (isActive) {
    await supabase.rpc("generate_recurring_classes", { p_rule_id: ruleId });
  }

  revalidatePath("/clases");
  revalidatePath("/portal");
  return {
    ok: true,
    message: isActive
      ? "Serie reactivada y sincronizada."
      : "Serie pausada (no generará nuevas fechas futuras; las clases ya creadas se conservan).",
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
  revalidatePath("/portal");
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
  revalidatePath("/portal");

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
  revalidatePath("/portal");

  return { ok: true, message: "Inscripción cancelada." };
}
