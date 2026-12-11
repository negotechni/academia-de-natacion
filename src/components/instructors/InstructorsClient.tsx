"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  Pencil,
  Plus,
  Shield,
  UserCog,
  Users,
  X,
} from "lucide-react";
import {
  saveInstructorAction,
  updateUserAccessAction,
} from "@/actions/instructors";
import { ROLE_LABELS } from "@/lib/format";
import type { Instructor, Profile, UserRole } from "@/lib/types";
import { DemoBadge, StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ToastBanner } from "@/components/ui/ToastBanner";

const DAYS_KEYS = [
  { key: "lunes", label: "Lunes" },
  { key: "martes", label: "Martes" },
  { key: "miercoles", label: "Miércoles" },
  { key: "jueves", label: "Jueves" },
  { key: "viernes", label: "Viernes" },
  { key: "sabado", label: "Sábado" },
  { key: "domingo", label: "Domingo" },
];

export function InstructorsClient({
  instructors,
  classCounts,
  profiles,
  role,
  currentUserId,
}: {
  instructors: Instructor[];
  classCounts: Record<string, number>;
  profiles: Profile[];
  role: UserRole;
  currentUserId: string;
}) {
  const router = useRouter();
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<"instructors" | "users">("instructors");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Instructor modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Instructor | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [profileId, setProfileId] = useState("");
  const [specialtiesText, setSpecialtiesText] = useState("");
  const [availability, setAvailability] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userSavingId, setUserSavingId] = useState<string | null>(null);

  function openNew() {
    setEditing(null);
    setFullName("");
    setEmail("");
    setPhone("");
    setProfileId("");
    setSpecialtiesText("");
    setAvailability({});
    setNotes("");
    setIsActive(true);
    setModalOpen(true);
  }

  function openEdit(inst: Instructor) {
    setEditing(inst);
    setFullName(inst.full_name);
    setEmail(inst.email ?? "");
    setPhone(inst.phone ?? "");
    setProfileId(inst.profile_id ?? "");
    setSpecialtiesText((inst.specialties ?? []).join(", "));
    setAvailability(inst.availability ?? {});
    setNotes(inst.notes ?? "");
    setIsActive(inst.is_active);
    setModalOpen(true);
  }

  async function handleSaveInstructor(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    const cleanAvail: Record<string, string> = {};
    for (const [k, v] of Object.entries(availability)) {
      if (v.trim()) cleanAvail[k] = v.trim();
    }
    const res = await saveInstructorAction({
      id: editing?.id,
      profile_id: profileId,
      full_name: fullName,
      email,
      phone,
      specialties: specialtiesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      availability: cleanAvail,
      notes,
      is_active: isActive,
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "No se pudo guardar." });
      return;
    }
    setModalOpen(false);
    setFeedback({ type: "success", text: res.message ?? "Guardado." });
    router.refresh();
  }

  async function handleUpdateUser(
    p: Profile,
    nextRole: UserRole,
    nextActive: boolean
  ) {
    setUserSavingId(p.id);
    setFeedback(null);
    const res = await updateUserAccessAction({
      profile_id: p.id,
      role: nextRole,
      is_active: nextActive,
    });
    setUserSavingId(null);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Actualizado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al actualizar." });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Instructores y Usuarios
          </h1>
          <p className="text-sm text-slate-500">
            Administra instructores, especialidades, disponibilidad y cuentas con permisos por rol.
          </p>
        </div>
        {isAdmin ? (
          <button type="button" onClick={openNew} className="btn-primary">
            <Plus className="h-4 w-4" /> Nuevo instructor
          </button>
        ) : null}
      </div>

      {feedback ? (
        <ToastBanner
          type={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      <div className="flex gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab("instructors")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold cursor-pointer ${
            tab === "instructors"
              ? "bg-sky-600 text-white"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Users className="h-4 w-4" /> Instructores ({instructors.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("users")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold cursor-pointer ${
            tab === "users"
              ? "bg-sky-600 text-white"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Shield className="h-4 w-4" /> Usuarios y Roles ({profiles.length})
        </button>
      </div>

      {tab === "instructors" ? (
        instructors.length === 0 ? (
          <EmptyState
            icon={UserCog}
            title="Sin instructores registrados"
            description="Agrega instructores para asignarlos a clases y vincularlos con su cuenta de usuario."
            action={
              isAdmin ? (
                <button type="button" onClick={openNew} className="btn-primary">
                  <Plus className="h-4 w-4" /> Registrar instructor
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {instructors.map((inst) => {
              const linkedUser = profiles.find((p) => p.id === inst.profile_id);
              const availEntries = Object.entries(inst.availability ?? {}).filter(
                ([, v]) => Boolean(v)
              );
              return (
                <div
                  key={inst.id}
                  className="card p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-slate-900">
                            {inst.full_name}
                          </h3>
                          {inst.is_demo ? <DemoBadge /> : null}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {inst.phone || "Sin teléfono"} ·{" "}
                          {inst.email || "Sin correo"}
                        </p>
                      </div>
                      <StatusBadge tone={inst.is_active ? "emerald" : "neutral"}>
                        {inst.is_active ? "Activo" : "Inactivo"}
                      </StatusBadge>
                    </div>

                    {inst.specialties?.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {inst.specialties.map((sp) => (
                          <span
                            key={sp}
                            className="rounded-lg bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800"
                          >
                            {sp}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {availEntries.length > 0 ? (
                      <div className="rounded-xl bg-slate-50 p-3 text-xs space-y-1">
                        <p className="font-semibold text-slate-600 uppercase text-[10px]">
                          Disponibilidad
                        </p>
                        {availEntries.map(([day, hours]) => (
                          <div key={day} className="flex justify-between">
                            <span className="capitalize text-slate-500">
                              {day}:
                            </span>
                            <span className="font-medium text-slate-800">
                              {hours}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3.5 w-3.5 text-sky-600" />
                        <strong>{classCounts[inst.id] ?? 0}</strong> clases asignadas
                      </span>
                      {linkedUser ? (
                        <StatusBadge tone="indigo">
                          Cuenta vinculada
                        </StatusBadge>
                      ) : (
                        <span className="text-slate-400">Sin cuenta</span>
                      )}
                    </div>
                  </div>

                  {isAdmin ? (
                    <div className="flex justify-end border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => openEdit(inst)}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )
      ) : null}

      {tab === "users" ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 text-xs text-sky-900 leading-relaxed">
            <strong>Acceso seguro con Supabase Auth:</strong> los nuevos miembros del personal pueden registrarse en{" "}
            <code className="font-semibold">/registro</code> y quedarán en estado{" "}
            <strong>Pendiente</strong> hasta que un Administrador active su acceso y asigne su rol (
            <strong>Administrador</strong>, <strong>Recepción</strong> o{" "}
            <strong>Instructor</strong>). Para el rol Instructor, vincula su cuenta al perfil correspondiente en la pestaña Instructores.
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Usuario</th>
                    <th className="px-4 py-3 text-left">Correo</th>
                    <th className="px-4 py-3 text-left">Rol</th>
                    <th className="px-4 py-3 text-left">Acceso</th>
                    {isAdmin ? (
                      <th className="px-4 py-3 text-right">Gestión</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {profiles.map((p) => {
                    const isSelf = p.id === currentUserId;
                    const busy = userSavingId === p.id;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {p.full_name || "Sin nombre"}{" "}
                          {isSelf ? (
                            <span className="text-xs font-normal text-sky-700">
                              (Tú)
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {p.email}
                        </td>
                        <td className="px-4 py-3">
                          {isAdmin ? (
                            <select
                              value={p.role}
                              disabled={busy}
                              onChange={(e) =>
                                handleUpdateUser(
                                  p,
                                  e.target.value as UserRole,
                                  p.is_active
                                )
                              }
                              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold bg-white"
                            >
                              <option value="admin">Administrador</option>
                              <option value="reception">Recepción</option>
                              <option value="instructor">Instructor</option>
                            </select>
                          ) : (
                            <StatusBadge tone="sky">
                              {ROLE_LABELS[p.role]}
                            </StatusBadge>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge tone={p.is_active ? "emerald" : "amber"}>
                            {p.is_active ? "Activo" : "Pendiente / Bloqueado"}
                          </StatusBadge>
                        </td>
                        {isAdmin ? (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleUpdateUser(p, p.role, !p.is_active)
                              }
                              className={`text-xs font-semibold px-3 py-1.5 rounded-lg border cursor-pointer ${
                                p.is_active
                                  ? "border-rose-200 text-rose-700 hover:bg-rose-50"
                                  : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                              }`}
                            >
                              {busy
                                ? "..."
                                : p.is_active
                                  ? "Desactivar"
                                  : "Activar acceso"}
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal Instructor */}
      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="my-8 w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? "Editar instructor" : "Nuevo instructor"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveInstructor} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="label-field">Nombre completo *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Teléfono</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Correo</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label-field">
                    Especialidades (separadas por coma)
                  </label>
                  <input
                    type="text"
                    value={specialtiesText}
                    onChange={(e) => setSpecialtiesText(e.target.value)}
                    placeholder="Infantil, Principiante, Crol, Competitivo"
                    className="input-field"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label-field">
                    Vincular cuenta de usuario (opcional)
                  </label>
                  <select
                    value={profileId}
                    onChange={(e) => setProfileId(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Sin vincular</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name || p.email} ({ROLE_LABELS[p.role]})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                <p className="text-xs font-bold uppercase text-slate-600">
                  Disponibilidad semanal (ej. 08:00-14:00)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {DAYS_KEYS.map((d) => (
                    <div key={d.key} className="flex items-center gap-2">
                      <span className="w-20 text-xs font-medium text-slate-600">
                        {d.label}
                      </span>
                      <input
                        type="text"
                        value={availability[d.key] ?? ""}
                        onChange={(e) =>
                          setAvailability((prev) => ({
                            ...prev,
                            [d.key]: e.target.value,
                          }))
                        }
                        placeholder="08:00-16:00"
                        className="input-field py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="label-field">Notas</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="input-field"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-600"
                />
                <span className="text-sm font-medium text-slate-700">
                  Instructor activo
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={saving} className="btn-primary">
                  {saving ? "Guardando..." : "Guardar instructor"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
