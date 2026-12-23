"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Send, Waves } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { SwimmingLevel } from "@/lib/types";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { APP_NAME } from "@/lib/brand";

export function RegistrationRequestForm({
  academy,
}: {
  academy: {
    id: string;
    name: string;
    slug: string;
    timezone: string;
    cancellation_notice_hours: number;
    cancellation_policy_notes: string | null;
    swimming_levels: SwimmingLevel[];
  };
}) {
  const [applicantName, setApplicantName] = useState("");
  const [applicantEmail, setApplicantEmail] = useState("");
  const [applicantPhone, setApplicantPhone] = useState("");
  const [isGuardian, setIsGuardian] = useState(false);
  const [relationship, setRelationship] = useState("Madre / Padre");
  const [studentName, setStudentName] = useState("");
  const [studentBirthDate, setStudentBirthDate] = useState("");
  const [levelCode, setLevelCode] = useState(
    academy.swimming_levels[0]?.code ?? "principiante"
  );
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc(
        "submit_client_registration_request",
        {
          p_academy_slug: academy.slug,
          p_applicant_name: applicantName.trim(),
          p_applicant_email: applicantEmail.trim().toLowerCase(),
          p_applicant_phone: applicantPhone.trim() || null,
          p_is_guardian: isGuardian,
          p_relationship: isGuardian ? relationship.trim() : "Titular",
          p_student_name: isGuardian
            ? studentName.trim()
            : applicantName.trim(),
          p_student_birth_date: studentBirthDate || null,
          p_requested_level_code: levelCode,
          p_notes: notes.trim() || null,
        }
      );

      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }
      setSubmitted(true);
    } catch {
      setError("No se pudo enviar la solicitud. Intenta nuevamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0c2d48] via-[#0e4268] to-sky-700 p-4">
      <div className="w-full max-w-xl rounded-3xl bg-white p-5 sm:p-8 shadow-2xl border border-white/20 space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-sky-700">
            <Waves className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
              {APP_NAME} · Solicitud de acceso
            </p>
            <h1 className="text-xl font-bold text-slate-900">
              ¡Bienvenido a {academy.name}!
            </h1>
          </div>
        </div>

        {submitted ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center space-y-3">
            <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
            <h2 className="text-lg font-bold text-slate-900">
              ¡Solicitud recibida en estado Pendiente!
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Un administrador de <strong>{academy.name}</strong> revisará tu
              solicitud y la vinculará con la ficha del alumno correspondiente.
              Por seguridad, el acceso a saldos y reservas permanece bloqueado
              hasta su aprobación. Cuando sea aprobada recibirás tu enlace
              seguro de activación en <strong>{applicantEmail}</strong>.
            </p>
            <div className="pt-2">
              <Link href="/login" className="btn-secondary">
                Ir a iniciar sesión
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 space-y-1">
              <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-sky-600" />
                Validación manual por la academia
              </p>
              <p>
                Tu solicitud quedará <strong>pendiente de aprobación</strong>.
                No vinculamos cuentas automáticamente por coincidencia de
                nombre o correo para proteger la privacidad de todos los alumnos.
              </p>
            </div>

            <ToastBanner
              type="error"
              message={error}
              onDismiss={() => setError(null)}
            />

            <form onSubmit={handleSubmit} className="space-y-4">
              <label className="flex items-center gap-2.5 cursor-pointer select-none rounded-xl border border-slate-200 bg-sky-50/40 px-4 py-3">
                <input
                  type="checkbox"
                  checked={isGuardian}
                  onChange={(e) => setIsGuardian(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-600"
                />
                <span className="text-sm font-medium text-slate-800">
                  Soy padre, madre o responsable de un alumno menor de edad
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="label-field">
                    {isGuardian
                      ? "Nombre completo del responsable *"
                      : "Tu nombre completo *"}
                  </label>
                  <input
                    type="text"
                    required
                    value={applicantName}
                    onChange={(e) => setApplicantName(e.target.value)}
                    placeholder="Nombre y apellido"
                    className="input-field"
                  />
                </div>

                <div>
                  <label className="label-field">Correo electrónico *</label>
                  <input
                    type="email"
                    required
                    value={applicantEmail}
                    onChange={(e) => setApplicantEmail(e.target.value)}
                    placeholder="tu@correo.com"
                    className="input-field"
                  />
                </div>

                <div>
                  <label className="label-field">Teléfono de contacto</label>
                  <input
                    type="tel"
                    value={applicantPhone}
                    onChange={(e) => setApplicantPhone(e.target.value)}
                    placeholder="+505 8888-0000"
                    className="input-field"
                  />
                </div>

                {isGuardian ? (
                  <>
                    <div>
                      <label className="label-field">
                        Nombre completo del alumno *
                      </label>
                      <input
                        type="text"
                        required
                        value={studentName}
                        onChange={(e) => setStudentName(e.target.value)}
                        placeholder="Nombre del menor"
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="label-field">Parentesco *</label>
                      <input
                        type="text"
                        required
                        value={relationship}
                        onChange={(e) => setRelationship(e.target.value)}
                        placeholder="Madre, Padre, Tutor..."
                        className="input-field"
                      />
                    </div>
                  </>
                ) : null}

                <div>
                  <label className="label-field">
                    Fecha de nacimiento del alumno
                  </label>
                  <input
                    type="date"
                    value={studentBirthDate}
                    onChange={(e) => setStudentBirthDate(e.target.value)}
                    className="input-field"
                  />
                </div>

                <div>
                  <label className="label-field">Nivel estimado</label>
                  <select
                    value={levelCode}
                    onChange={(e) => setLevelCode(e.target.value)}
                    className="input-field"
                  >
                    {academy.swimming_levels.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="label-field">
                  Comentarios o preferencia de horario (opcional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="input-field"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full py-3"
              >
                <Send className="h-4 w-4" />
                {loading ? "Enviando solicitud..." : "Enviar solicitud de acceso"}
              </button>
            </form>

            <div className="pt-2 border-t border-slate-100 text-center text-xs text-slate-500">
              ¿Ya tienes cuenta activada?{" "}
              <Link
                href="/login"
                className="font-semibold text-sky-700 hover:underline"
              >
                Iniciar sesión
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
