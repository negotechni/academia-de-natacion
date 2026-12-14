"use client";

import { useState } from "react";
import { Plus, Trash2, UserCheck, X } from "lucide-react";
import { saveStudentAction } from "@/actions/students";
import { todayISO } from "@/lib/format";
import type { Student, SwimmingLevel } from "@/lib/types";
import { ToastBanner } from "@/components/ui/ToastBanner";

interface GuardianDraft {
  id?: string;
  full_name: string;
  relationship: string;
  phone: string;
  email: string;
  is_primary: boolean;
  notes: string;
}

export function StudentFormModal({
  open,
  student,
  levels,
  onClose,
  onSaved,
}: {
  open: boolean;
  student: Student | null;
  levels: SwimmingLevel[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [fullName, setFullName] = useState(student?.full_name ?? "");
  const [birthDate, setBirthDate] = useState(student?.birth_date ?? "");
  const [isMinor, setIsMinor] = useState(student?.is_minor ?? false);
  const [email, setEmail] = useState(student?.email ?? "");
  const [phone, setPhone] = useState(student?.phone ?? "");
  const [emergencyContact, setEmergencyContact] = useState(
    student?.emergency_contact ?? ""
  );
  const [levelCode, setLevelCode] = useState(
    student?.level_code ?? levels[0]?.code ?? "principiante"
  );
  const [status, setStatus] = useState<"active" | "inactive" | "paused">(
    student?.status ?? "active"
  );
  const [enrolledAt, setEnrolledAt] = useState(
    student?.enrolled_at ?? todayISO()
  );
  const [medicalNotes, setMedicalNotes] = useState(
    student?.medical_notes ?? ""
  );
  const [notes, setNotes] = useState(student?.notes ?? "");
  const [guardians, setGuardians] = useState<GuardianDraft[]>(
    (student?.guardians ?? []).map((g) => ({
      id: g.id,
      full_name: g.full_name,
      relationship: g.relationship,
      phone: g.phone,
      email: g.email ?? "",
      is_primary: g.is_primary,
      notes: g.notes ?? "",
    }))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function handleBirthDateChange(val: string) {
    setBirthDate(val);
    if (val) {
      const dob = new Date(val);
      const today = new Date();
      let age = today.getFullYear() - dob.getFullYear();
      const m = today.getMonth() - dob.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age -= 1;
      if (age < 18) {
        setIsMinor(true);
        if (guardians.length === 0) {
          setGuardians([
            {
              full_name: "",
              relationship: "Madre / Padre",
              phone: "",
              email: "",
              is_primary: true,
              notes: "",
            },
          ]);
        }
      }
    }
  }

  function addGuardian() {
    setGuardians((prev) => [
      ...prev,
      {
        full_name: "",
        relationship: "Madre / Padre",
        phone: "",
        email: "",
        is_primary: prev.length === 0,
        notes: "",
      },
    ]);
  }

  function updateGuardian(
    idx: number,
    patch: Partial<GuardianDraft>
  ) {
    setGuardians((prev) =>
      prev.map((g, i) => (i === idx ? { ...g, ...patch } : g))
    );
  }

  function removeGuardian(idx: number) {
    setGuardians((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const res = await saveStudentAction({
      id: student?.id,
      full_name: fullName,
      birth_date: birthDate,
      is_minor: isMinor,
      email,
      phone,
      emergency_contact: emergencyContact,
      level_code: levelCode,
      status,
      enrolled_at: enrolledAt,
      medical_notes: medicalNotes,
      notes,
      guardians: isMinor ? guardians : guardians.filter((g) => g.full_name.trim()),
    });
    setSaving(false);

    if (!res.ok) {
      setError(res.error ?? "No se pudo guardar el alumno.");
      return;
    }
    onSaved(res.message ?? "Alumno guardado.");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="my-8 w-full max-w-2xl rounded-2xl bg-white shadow-xl border border-slate-200 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-lg font-bold text-slate-900">
            {student ? "Editar alumno" : "Nuevo alumno"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="overflow-y-auto px-6 py-5 space-y-5"
        >
          <ToastBanner
            type="error"
            message={error}
            onDismiss={() => setError(null)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="label-field">Nombre completo *</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ej. Sofía Hernández"
                className="input-field"
              />
            </div>

            <div>
              <label className="label-field">Fecha de nacimiento</label>
              <input
                type="date"
                value={birthDate}
                onChange={(e) => handleBirthDateChange(e.target.value)}
                className="input-field"
              />
            </div>

            <div>
              <label className="label-field">Fecha de inscripción *</label>
              <input
                type="date"
                required
                value={enrolledAt}
                onChange={(e) => setEnrolledAt(e.target.value)}
                className="input-field"
              />
            </div>

            <div>
              <label className="label-field">Nivel de natación *</label>
              <select
                value={levelCode}
                onChange={(e) => setLevelCode(e.target.value)}
                className="input-field"
              >
                {levels.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label-field">Estado *</label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as "active" | "inactive" | "paused")
                }
                className="input-field"
              >
                <option value="active">Activo</option>
                <option value="paused">En pausa</option>
                <option value="inactive">Inactivo</option>
              </select>
            </div>

            <div>
              <label className="label-field">Teléfono del alumno</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+505 8888-0000"
                className="input-field"
              />
            </div>

            <div>
              <label className="label-field">Correo electrónico</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alumno@correo.com"
                className="input-field"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="label-field">Contacto de emergencia</label>
              <input
                type="text"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                placeholder="Nombre y teléfono en caso de emergencia"
                className="input-field"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="flex items-center gap-2.5 cursor-pointer select-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <input
                  type="checkbox"
                  checked={isMinor}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsMinor(checked);
                    if (checked && guardians.length === 0) {
                      addGuardian();
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-sky-600"
                />
                <span className="text-sm font-medium text-slate-800">
                  El alumno es menor de edad (requiere registrar responsable)
                </span>
              </label>
            </div>
          </div>

          {/* Guardians Section */}
          {isMinor || guardians.length > 0 ? (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/40 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-sky-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Responsables / Tutores {isMinor ? "*" : ""}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={addGuardian}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  <Plus className="h-3.5 w-3.5" /> Agregar responsable
                </button>
              </div>

              {guardians.map((g, idx) => (
                <div
                  key={g.id ?? idx}
                  className="rounded-xl bg-white border border-slate-200 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-slate-500">
                      Responsable #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeGuardian(idx)}
                      className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Quitar
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="label-field">Nombre completo *</label>
                      <input
                        type="text"
                        required={isMinor}
                        value={g.full_name}
                        onChange={(e) =>
                          updateGuardian(idx, { full_name: e.target.value })
                        }
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="label-field">Parentesco *</label>
                      <input
                        type="text"
                        required={isMinor}
                        value={g.relationship}
                        onChange={(e) =>
                          updateGuardian(idx, { relationship: e.target.value })
                        }
                        placeholder="Madre, Padre, Tutor..."
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="label-field">Teléfono *</label>
                      <input
                        type="tel"
                        required={isMinor}
                        value={g.phone}
                        onChange={(e) =>
                          updateGuardian(idx, { phone: e.target.value })
                        }
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="label-field">Correo electrónico</label>
                      <input
                        type="email"
                        value={g.email}
                        onChange={(e) =>
                          updateGuardian(idx, { email: e.target.value })
                        }
                        className="input-field"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label-field">Notas médicas / alergias</label>
              <textarea
                rows={3}
                value={medicalNotes}
                onChange={(e) => setMedicalNotes(e.target.value)}
                placeholder="Alergias, condiciones médicas relevantes..."
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Observaciones generales</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Preferencias de horario, objetivos, notas..."
                className="input-field"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="btn-secondary"
            >
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving
                ? "Guardando..."
                : student
                  ? "Guardar cambios"
                  : "Registrar alumno"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
