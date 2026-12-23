"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  GraduationCap,
  Link2,
  MailPlus,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  createClientInvitationAction,
  resendClientInvitationAction,
  reviewRegistrationRequestAction,
  revokeClientInvitationAction,
  revokeClientLinkAction,
} from "@/actions/client-access";
import {
  inviteAcademyMemberAction,
  revokeAcademyInvitationAction,
} from "@/actions/instructors";
import { formatDate, formatDateTime, ROLE_LABELS } from "@/lib/format";
import type {
  AcademyInvitation,
  ClientInvitation,
  ClientRegistrationRequest,
  ClientStudentLink,
  Instructor,
  Student,
  UserRole,
} from "@/lib/types";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner } from "@/components/ui/ToastBanner";

type AccessTab = "invitar" | "solicitudes" | "vinculos";

export function ClientAccessAdminClient({
  academySlug,
  academyName,
  role,
  renderedAtMs,
  students,
  instructors,
  invitations,
  staffInvitations,
  requests,
  links,
}: {
  academySlug: string;
  academyName: string;
  role: UserRole;
  renderedAtMs: number;
  students: Pick<
    Student,
    "id" | "full_name" | "email" | "is_minor" | "status" | "level_code"
  >[];
  instructors: Pick<
    Instructor,
    "id" | "full_name" | "email" | "phone" | "profile_id" | "is_active"
  >[];
  invitations: ClientInvitation[];
  staffInvitations: AcademyInvitation[];
  requests: ClientRegistrationRequest[];
  links: ClientStudentLink[];
}) {
  const router = useRouter();
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<AccessTab>("invitar");
  const [inviteType, setInviteType] = useState<"client" | "instructor">("client");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Client Invite Form
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [relationship, setRelationship] = useState("Titular");
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [expiresHours, setExpiresHours] = useState("72");
  const [inviting, setInviting] = useState(false);

  // Instructor Invite Form
  const [selectedInstructorId, setSelectedInstructorId] = useState<string>(
    instructors.find((i) => !i.profile_id)?.id ?? "__create__"
  );
  const [instEmail, setInstEmail] = useState(
    instructors.find((i) => !i.profile_id)?.email ?? ""
  );
  const [instName, setInstName] = useState(
    instructors.find((i) => !i.profile_id)?.full_name ?? ""
  );
  const [instPhone, setInstPhone] = useState(
    instructors.find((i) => !i.profile_id)?.phone ?? ""
  );
  const [instSpecialties, setInstSpecialties] = useState("");

  // Request review modal
  const [reviewReq, setReviewReq] = useState<ClientRegistrationRequest | null>(
    null
  );
  const [approveMode, setApproveMode] = useState<"create" | "existing">(
    "create"
  );
  const [linkStudentId, setLinkStudentId] = useState(students[0]?.id ?? "");
  const [reviewNotes, setReviewNotes] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);

  const studentNameMap = useMemo(() => {
    const m: Record<string, string> = {};
    students.forEach((s) => {
      m[s.id] = s.full_name;
    });
    return m;
  }, [students]);

  const pendingRequestsCount = requests.filter(
    (r) => r.status === "pending"
  ).length;
  const activeLinksCount = links.filter((l) => l.status === "active").length;

  const appBase = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  const publicRequestUrl = appBase
    ? `${appBase}/solicitar/${academySlug}`
    : `/solicitar/${academySlug}`;

  function copyText(key: string, value: string) {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    const resolved =
      value.startsWith("/") && typeof window !== "undefined"
        ? `${window.location.origin}${value}`
        : value;
    void navigator.clipboard.writeText(resolved);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  function toggleStudent(id: string) {
    setSelectedStudentIds((prev) => {
      const next = prev.includes(id)
        ? prev.filter((x) => x !== id)
        : [...prev, id];
      // Auto-fill name & email if selecting a single adult student and inputs are still blank
      if (next.length === 1 && !prev.includes(id)) {
        const picked = students.find((s) => s.id === id);
        if (picked && !picked.is_minor) {
          if (!fullName.trim()) setFullName(picked.full_name);
          if (!email.trim() && picked.email) setEmail(picked.email);
        }
      }
      return next;
    });
  }

  function handleSelectInstructorForInvite(val: string) {
    setSelectedInstructorId(val);
    if (val === "__create__") {
      setInstName("");
      setInstEmail("");
      setInstPhone("");
      return;
    }
    const picked = instructors.find((i) => i.id === val);
    if (picked) {
      setInstName(picked.full_name);
      setInstEmail(picked.email ?? "");
      setInstPhone(picked.phone ?? "");
    }
  }

  async function handleSendInstructorInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviting(true);
    setFeedback(null);
    setGeneratedLink(null);
    const isCreating = selectedInstructorId === "__create__";
    const res = await inviteAcademyMemberAction({
      email: instEmail,
      full_name: instName,
      role: "instructor",
      instructor_id: isCreating ? undefined : selectedInstructorId,
      create_instructor: isCreating,
      phone: isCreating ? instPhone : undefined,
      specialties: isCreating
        ? instSpecialties
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
    });
    setInviting(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "No se pudo invitar." });
      return;
    }
    setInstEmail("");
    setInstName("");
    setInstPhone("");
    setInstSpecialties("");
    setSelectedInstructorId("__create__");
    setFeedback({
      type: "success",
      text: res.message ?? "Invitación de instructor enviada.",
    });
    router.refresh();
  }

  async function handleRevokeStaffInvite(id: string) {
    setFeedback(null);
    const res = await revokeAcademyInvitationAction(id);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Revocada." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo revocar." });
    }
  }

  async function handleSendInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviting(true);
    setFeedback(null);
    setGeneratedLink(null);
    const res = await createClientInvitationAction({
      email,
      full_name: fullName,
      relationship,
      student_ids: selectedStudentIds,
      expires_hours: Number(expiresHours) || 72,
    });
    setInviting(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "No se pudo invitar." });
      return;
    }
    setEmail("");
    setFullName("");
    setSelectedStudentIds([]);
    if (res.data?.activationUrl) setGeneratedLink(res.data.activationUrl);
    setFeedback({ type: "success", text: res.message ?? "Invitación creada." });
    router.refresh();
  }

  async function handleResend(id: string) {
    setFeedback(null);
    setGeneratedLink(null);
    const res = await resendClientInvitationAction(id);
    if (res.ok) {
      if (res.data?.activationUrl) setGeneratedLink(res.data.activationUrl);
      setFeedback({ type: "success", text: res.message ?? "Reenviada." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo reenviar." });
    }
  }

  async function handleRevokeInvite(id: string) {
    setFeedback(null);
    const res = await revokeClientInvitationAction(id);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Revocada." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo revocar." });
    }
  }

  async function handleReviewDecision(decision: "approved" | "rejected") {
    if (!reviewReq) return;
    setReviewBusy(true);
    setFeedback(null);
    setGeneratedLink(null);
    const res = await reviewRegistrationRequestAction({
      request_id: reviewReq.id,
      decision,
      student_id:
        decision === "approved" && approveMode === "existing"
          ? linkStudentId
          : undefined,
      create_student: decision === "approved" && approveMode === "create",
      review_notes: reviewNotes,
    });
    setReviewBusy(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "Error al revisar." });
      return;
    }
    setReviewReq(null);
    setReviewNotes("");
    if (res.data?.activationUrl) setGeneratedLink(res.data.activationUrl);
    setFeedback({ type: "success", text: res.message ?? "Solicitud procesada." });
    router.refresh();
  }

  async function handleRevokeLink(linkId: string) {
    setFeedback(null);
    const res = await revokeClientLinkAction(linkId);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Acceso revocado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo revocar." });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Portal de Clientes — Invitaciones y Solicitudes
          </h1>
          <p className="text-sm text-slate-500">
            Invita clientes o responsables de menores con enlaces de un solo uso y aprueba solicitudes de registro de{" "}
            <strong>{academyName}</strong>.
          </p>
        </div>
      </div>

      {/* Public Registration Link Card */}
      <div className="card p-4 bg-sky-50/60 border-sky-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-sky-950">
          <Link2 className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">
              Enlace público de solicitud de registro de esta academia
            </p>
            <p className="font-mono text-sky-800 break-all mt-0.5">
              {publicRequestUrl}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => copyText("public_url", publicRequestUrl)}
          className="btn-secondary text-xs py-2 px-3 shrink-0"
        >
          {copiedKey === "public_url" ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" /> Copiado
            </>
          ) : (
            <>
              <ClipboardCopy className="h-3.5 w-3.5" /> Copiar enlace
            </>
          )}
        </button>
      </div>

      {feedback ? (
        <ToastBanner
          type={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {generatedLink ? (
        <div className="card p-4 border-emerald-300 bg-emerald-50 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              Enlace seguro de activación (un solo uso):
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => copyText("activation_url", generatedLink)}
                className="btn-secondary text-xs py-1.5 px-2.5"
              >
                {copiedKey === "activation_url" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" /> Copiado
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="h-3.5 w-3.5" /> Copiar enlace
                  </>
                )}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `¡Hola! Te invitamos a activar tu acceso al portal de ${academyName} en NadoFlow. Entra aquí para activar tu cuenta:\n${generatedLink}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition"
              >
                <MessageCircle className="h-3.5 w-3.5" /> Enviar por WhatsApp
              </a>
            </div>
          </div>
          <p className="font-mono text-xs text-emerald-950 bg-white/80 rounded-lg p-2.5 border border-emerald-200 break-all">
            {generatedLink}
          </p>
          <p className="text-[11px] text-emerald-800">
            Comparte este enlace directamente por WhatsApp o correo con el cliente. El cliente definirá su propia contraseña al activarlo.
          </p>
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "invitar", label: `Invitaciones (${invitations.length})`, icon: MailPlus },
          {
            id: "solicitudes",
            label: `Solicitudes (${pendingRequestsCount} pendientes)`,
            icon: UserPlus,
          },
          {
            id: "vinculos",
            label: `Cuentas Vinculadas (${activeLinksCount})`,
            icon: UserCheck,
          },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as AccessTab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold cursor-pointer ${
                tab === t.id
                  ? "bg-sky-600 text-white"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: INVITATIONS */}
      {tab === "invitar" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 card p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Enviar invitación de acceso
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Elige si estás invitando a un <strong>Cliente / Responsable</strong> o a un <strong>Instructor</strong> de {academyName}.
              </p>
            </div>

            {/* Role / Person Type Selector */}
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setInviteType("client");
                  setFeedback(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-bold transition cursor-pointer ${
                  inviteType === "client"
                    ? "bg-white text-sky-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Users className="h-3.5 w-3.5" /> Cliente / Alumno
              </button>
              <button
                type="button"
                onClick={() => {
                  setInviteType("instructor");
                  setFeedback(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-bold transition cursor-pointer ${
                  inviteType === "instructor"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <GraduationCap className="h-3.5 w-3.5" /> Instructor
              </button>
            </div>

            {inviteType === "client" ? (
              <form onSubmit={handleSendInvite} className="space-y-4">
                <div>
                  <label className="label-field">
                    Fichas de alumno a vincular ({selectedStudentIds.length}{" "}
                    seleccionadas) *
                  </label>
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-slate-50/50">
                    {students.length === 0 ? (
                      <p className="p-3 text-xs text-slate-500">
                        Primero registra al menos un alumno en el módulo Alumnos.
                      </p>
                    ) : (
                      students.map((s) => (
                        <label
                          key={s.id}
                          className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-white"
                        >
                          <input
                            type="checkbox"
                            checked={selectedStudentIds.includes(s.id)}
                            onChange={() => toggleStudent(s.id)}
                            className="h-4 w-4 rounded border-slate-300 text-sky-600"
                          />
                          <span className="font-medium text-slate-900">
                            {s.full_name}
                          </span>
                          {s.is_minor ? (
                            <StatusBadge tone="purple">Menor</StatusBadge>
                          ) : null}
                        </label>
                      ))
                    )}
                  </div>
                </div>

                <div>
                  <label className="label-field">
                    Correo del cliente o responsable *
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="cliente@correo.com"
                    className="input-field"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label-field">Nombre (opcional)</label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nombre"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="label-field">Relación *</label>
                    <select
                      value={relationship}
                      onChange={(e) => setRelationship(e.target.value)}
                      className="input-field"
                    >
                      <option value="Titular">Titular (alumno adulto)</option>
                      <option value="Madre">Madre</option>
                      <option value="Padre">Padre</option>
                      <option value="Responsable">Responsable / Tutor</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="label-field">
                    Vigencia del enlace (horas)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={336}
                    value={expiresHours}
                    onChange={(e) => setExpiresHours(e.target.value)}
                    className="input-field"
                  />
                </div>

                <button
                  type="submit"
                  disabled={inviting || selectedStudentIds.length === 0}
                  className="btn-primary w-full"
                >
                  <MailPlus className="h-4 w-4" />
                  {inviting
                    ? "Generando invitación..."
                    : "Crear y enviar invitación de cliente"}
                </button>
              </form>
            ) : !isAdmin ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                Solo un <strong>Administrador</strong> de la academia puede
                invitar y vincular cuentas de <strong>Instructores</strong>.
              </div>
            ) : (
              <form onSubmit={handleSendInstructorInvite} className="space-y-4">
                <div>
                  <label className="label-field">
                    ¿A qué instructor deseas invitar? *
                  </label>
                  <select
                    value={selectedInstructorId}
                    onChange={(e) =>
                      handleSelectInstructorForInvite(e.target.value)
                    }
                    className="input-field"
                  >
                    <option value="__create__">
                      + Crear nueva ficha de instructor al invitar
                    </option>
                    {instructors.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {inst.full_name}
                        {inst.profile_id
                          ? " (ya tiene cuenta vinculada)"
                          : " (sin cuenta todavía)"}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="label-field">
                    Nombre completo del instructor *
                  </label>
                  <input
                    type="text"
                    required
                    value={instName}
                    onChange={(e) => setInstName(e.target.value)}
                    placeholder="Ej. Carlos Méndez"
                    className="input-field"
                  />
                </div>

                <div>
                  <label className="label-field">
                    Correo electrónico del instructor *
                  </label>
                  <input
                    type="email"
                    required
                    value={instEmail}
                    onChange={(e) => setInstEmail(e.target.value)}
                    placeholder="instructor@correo.com"
                    className="input-field"
                  />
                </div>

                {selectedInstructorId === "__create__" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="label-field">Teléfono (opcional)</label>
                      <input
                        type="tel"
                        value={instPhone}
                        onChange={(e) => setInstPhone(e.target.value)}
                        placeholder="+505 8888-0000"
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="label-field">
                        Especialidades (coma)
                      </label>
                      <input
                        type="text"
                        value={instSpecialties}
                        onChange={(e) => setInstSpecialties(e.target.value)}
                        placeholder="Infantil, Crol"
                        className="input-field"
                      />
                    </div>
                  </div>
                ) : null}

                <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3 text-xs text-indigo-950">
                  El instructor recibirá una invitación con rol{" "}
                  <strong>Instructor</strong> y quedará{" "}
                  <strong>vinculado automáticamente</strong> a su ficha para ver
                  sus clases asignadas y pasar lista.
                </div>

                <button
                  type="submit"
                  disabled={inviting}
                  className="btn-primary w-full bg-indigo-600 hover:bg-indigo-700"
                >
                  <GraduationCap className="h-4 w-4" />
                  {inviting
                    ? "Enviando invitación..."
                    : "Enviar invitación de Instructor"}
                </button>
              </form>
            )}
          </div>

          {/* Invitations History */}
          <div className="lg:col-span-7 space-y-4">
            <div className="card p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">
                Invitaciones a Clientes ({invitations.length})
              </h2>
            {invitations.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                No se han emitido invitaciones al portal todavía.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {invitations.map((inv) => {
                  const expired =
                    inv.status === "pending" &&
                    new Date(inv.expires_at).getTime() <= renderedAtMs;
                  const effectiveStatus = expired ? "expired" : inv.status;
                  return (
                    <div
                      key={inv.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900">
                            {inv.email}
                          </span>
                          <StatusBadge tone="sky">Cliente</StatusBadge>
                          <StatusBadge
                            tone={
                              effectiveStatus === "accepted"
                                ? "emerald"
                                : effectiveStatus === "pending"
                                  ? "amber"
                                  : "neutral"
                            }
                          >
                            {effectiveStatus === "accepted"
                              ? "Aceptada"
                              : effectiveStatus === "pending"
                                ? "Pendiente"
                                : effectiveStatus === "expired"
                                  ? "Vencida"
                                  : "Revocada"}
                          </StatusBadge>
                        </div>
                        <p className="text-slate-600">
                          {inv.relationship} · Alumnos:{" "}
                          <strong>
                            {inv.student_ids
                              .map((id) => studentNameMap[id] ?? "Alumno")
                              .join(", ")}
                          </strong>
                        </p>
                        <p className="text-slate-400">
                          Vence: {formatDateTime(inv.expires_at)}
                          {inv.resend_count > 0
                            ? ` · Reenviada ${inv.resend_count}x`
                            : ""}
                        </p>
                      </div>

                      {effectiveStatus !== "accepted" ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleResend(inv.id)}
                            className="btn-secondary text-xs py-1 px-2.5"
                          >
                            <RefreshCw className="h-3 w-3" /> Reenviar
                          </button>
                          {effectiveStatus !== "revoked" ? (
                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv.id)}
                              className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              Revocar
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
            </div>

            {isAdmin ? (
              <div className="card p-5 space-y-3">
                <h2 className="text-base font-bold text-slate-900">
                  Invitaciones a Instructores y Equipo ({staffInvitations.length})
                </h2>
                {staffInvitations.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4 text-center">
                    No hay invitaciones de instructores o equipo registradas todavía.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {staffInvitations.map((inv) => {
                      const instObj = inv.instructor_id
                        ? instructors.find((i) => i.id === inv.instructor_id)
                        : null;
                      const expired =
                        inv.status === "pending" &&
                        new Date(inv.expires_at).getTime() <= renderedAtMs;
                      const effectiveStatus = expired ? "expired" : inv.status;
                      return (
                        <div
                          key={inv.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-900">
                                {inv.email}
                              </span>
                              <StatusBadge tone="indigo">
                                {ROLE_LABELS[inv.role]}
                              </StatusBadge>
                              <StatusBadge
                                tone={
                                  effectiveStatus === "accepted"
                                    ? "emerald"
                                    : effectiveStatus === "pending"
                                      ? "amber"
                                      : "neutral"
                                }
                              >
                                {effectiveStatus === "accepted"
                                  ? "Aceptada"
                                  : effectiveStatus === "pending"
                                    ? "Pendiente"
                                    : effectiveStatus === "expired"
                                      ? "Vencida"
                                      : "Revocada"}
                              </StatusBadge>
                            </div>
                            <p className="text-slate-600">
                              {instObj ? (
                                <>
                                  Ficha de instructor:{" "}
                                  <strong>{instObj.full_name}</strong>
                                </>
                              ) : inv.full_name ? (
                                <>
                                  Nombre: <strong>{inv.full_name}</strong>
                                </>
                              ) : (
                                "Miembro de equipo"
                              )}
                            </p>
                            <p className="text-slate-400">
                              Vence: {formatDate(inv.expires_at)}
                            </p>
                          </div>

                          {effectiveStatus === "pending" ? (
                            <button
                              type="button"
                              onClick={() => handleRevokeStaffInvite(inv.id)}
                              className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer shrink-0"
                            >
                              Revocar
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* TAB 2: REGISTRATION REQUESTS */}
      {tab === "solicitudes" ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Solicitante</th>
                  <th className="px-4 py-3 text-left">Alumno solicitado</th>
                  <th className="px-4 py-3 text-left">Estado</th>
                  <th className="px-4 py-3 text-left">Fecha</th>
                  <th className="px-4 py-3 text-right">Revisión</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {requests.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      Aún no hay solicitudes enviadas desde el enlace público.
                    </td>
                  </tr>
                ) : (
                  requests.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-xs">
                        <p className="font-bold text-slate-900">
                          {r.applicant_name}
                        </p>
                        <p className="text-slate-600">{r.applicant_email}</p>
                        {r.applicant_phone ? (
                          <p className="text-slate-400">{r.applicant_phone}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="font-semibold text-slate-900">
                          {r.student_name}{" "}
                          {r.is_guardian ? (
                            <StatusBadge tone="purple">
                              Menor ({r.relationship})
                            </StatusBadge>
                          ) : null}
                        </p>
                        {r.notes ? (
                          <p className="text-slate-500 italic">{r.notes}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={
                            r.status === "approved"
                              ? "emerald"
                              : r.status === "rejected"
                                ? "rose"
                                : "amber"
                          }
                        >
                          {r.status === "approved"
                            ? "Aprobada"
                            : r.status === "rejected"
                              ? "Rechazada"
                              : "Pendiente"}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateTime(r.created_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {r.status === "pending" ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewReq(r);
                              setApproveMode("create");
                              setReviewNotes("");
                            }}
                            className="btn-primary text-xs py-1.5 px-3"
                          >
                            Revisar
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {r.review_notes || "Revisada"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* TAB 3: ACTIVE CLIENT-STUDENT LINKS */}
      {tab === "vinculos" ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Cuenta Cliente / Responsable</th>
                  <th className="px-4 py-3 text-left">Alumno vinculado</th>
                  <th className="px-4 py-3 text-left">Relación / Origen</th>
                  <th className="px-4 py-3 text-left">Estado</th>
                  <th className="px-4 py-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {links.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      Todavía no hay cuentas de clientes vinculadas.
                    </td>
                  </tr>
                ) : (
                  links.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-3 text-xs">
                        <p className="font-bold text-slate-900">
                          {l.profile?.full_name || "Cliente"}
                        </p>
                        <p className="text-slate-500">{l.profile?.email}</p>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900 text-xs">
                        {l.student?.full_name ?? "Alumno"}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {l.relationship} ·{" "}
                        <span className="text-slate-400">{l.verified_via}</span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={l.status === "active" ? "emerald" : "rose"}
                        >
                          {l.status === "active" ? "Activo" : "Revocado"}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {l.status === "active" ? (
                          <button
                            type="button"
                            onClick={() => handleRevokeLink(l.id)}
                            className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                          >
                            Revocar acceso
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* MODAL: Review Registration Request */}
      {reviewReq ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Revisar solicitud de registro
                </h2>
                <p className="text-xs text-slate-500">
                  {reviewReq.applicant_name} ({reviewReq.applicant_email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewReq(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
              <p>
                <strong>Alumno solicitado:</strong> {reviewReq.student_name} (
                {reviewReq.is_guardian
                  ? `Menor · ${reviewReq.relationship}`
                  : "Titular"}
                )
              </p>
              <p>
                <strong>Teléfono:</strong> {reviewReq.applicant_phone || "—"}
              </p>
              {reviewReq.notes ? (
                <p>
                  <strong>Notas:</strong> {reviewReq.notes}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <label className="label-field">
                Al aprobar, ¿cómo vincular la ficha de alumno?
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setApproveMode("create")}
                  className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                    approveMode === "create"
                      ? "bg-sky-600 text-white border-sky-600"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  Crear ficha nueva automáticamente
                </button>
                <button
                  type="button"
                  onClick={() => setApproveMode("existing")}
                  className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                    approveMode === "existing"
                      ? "bg-sky-600 text-white border-sky-600"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  Vincular a ficha existente
                </button>
              </div>

              {approveMode === "existing" ? (
                <select
                  value={linkStudentId}
                  onChange={(e) => setLinkStudentId(e.target.value)}
                  className="input-field mt-2"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            <div>
              <label className="label-field">Notas de revisión (opcional)</label>
              <input
                type="text"
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Motivo de aprobación o rechazo..."
                className="input-field"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={reviewBusy}
                onClick={() => handleReviewDecision("rejected")}
                className="btn-danger text-xs py-2 px-3"
              >
                <XCircle className="h-4 w-4" /> Rechazar
              </button>
              <button
                type="button"
                disabled={reviewBusy}
                onClick={() => handleReviewDecision("approved")}
                className="btn-primary text-xs py-2 px-4"
              >
                <CheckCircle2 className="h-4 w-4" />
                {reviewBusy ? "Procesando..." : "Aprobar y generar enlace"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
