"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  CheckCircle2,
  Link2,
  MailPlus,
  Pencil,
  Plus,
  Shield,
  UserCheck,
  UserCog,
  Users,
  X,
} from "lucide-react";
import {
  inviteAcademyMemberAction,
  revokeAcademyInvitationAction,
  saveInstructorAction,
  updateAcademyMemberAction,
} from "@/actions/instructors";
import { formatDate, ROLE_LABELS } from "@/lib/format";
import type {
  AcademyInvitation,
  AcademyMembership,
  Instructor,
  MembershipStatus,
  Profile,
  UserRole,
} from "@/lib/types";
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
  memberships,
  invitations,
  role,
  currentUserId,
  academyName,
}: {
  instructors: Instructor[];
  classCounts: Record<string, number>;
  memberships: (AcademyMembership & { profile: Profile })[];
  invitations: AcademyInvitation[];
  role: UserRole;
  currentUserId: string;
  academyName: string;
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
  const [sendInvite, setSendInvite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [quickInvitingId, setQuickInvitingId] = useState<string | null>(null);

  // Member & invite state
  const [memberSavingId, setMemberSavingId] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<UserRole>("instructor");
  const [inviteInstructorMode, setInviteInstructorMode] =
    useState<string>("__create__");
  const [inviting, setInviting] = useState(false);

  const unlinkedInstructors = instructors.filter((i) => !i.profile_id);

  function openNew(presetMember?: AcademyMembership & { profile: Profile }) {
    setEditing(null);
    setFullName(presetMember?.profile.full_name ?? "");
    setEmail(presetMember?.profile.email ?? "");
    setPhone(presetMember?.profile.phone ?? "");
    setProfileId(presetMember?.profile_id ?? "");
    setSpecialtiesText("");
    setAvailability({});
    setNotes("");
    setIsActive(true);
    setSendInvite(false);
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
    setSendInvite(false);
    setModalOpen(true);
  }

  function handleSelectAccountInModal(nextProfileId: string) {
    setProfileId(nextProfileId);
    if (!nextProfileId) return;
    setSendInvite(false);
    const member = memberships.find((m) => m.profile_id === nextProfileId);
    if (!member) return;
    if (member.profile.full_name) {
      setFullName(member.profile.full_name);
    }
    if (member.profile.email) {
      setEmail(member.profile.email);
    }
    if (member.profile.phone && !phone.trim()) {
      setPhone(member.profile.phone);
    }
  }

  async function handleQuickInviteInstructor(inst: Instructor) {
    if (!inst.email) {
      openEdit(inst);
      setFeedback({
        type: "error",
        text: `Agrega primero el correo electrónico de ${inst.full_name} para enviarle invitación.`,
      });
      return;
    }
    setQuickInvitingId(inst.id);
    setFeedback(null);
    const res = await inviteAcademyMemberAction({
      email: inst.email,
      full_name: inst.full_name,
      role: "instructor",
      instructor_id: inst.id,
    });
    setQuickInvitingId(null);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Invitación enviada." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo invitar." });
    }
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
      send_invite: !profileId && sendInvite,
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

  async function handleUpdateMember(
    m: AcademyMembership,
    nextRole: UserRole,
    nextStatus: MembershipStatus
  ) {
    setMemberSavingId(m.id);
    setFeedback(null);
    const res = await updateAcademyMemberAction({
      membership_id: m.id,
      role: nextRole,
      status: nextStatus,
    });
    setMemberSavingId(null);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Actualizado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al actualizar." });
    }
  }

  function handleInviteInstructorSelect(val: string) {
    setInviteInstructorMode(val);
    if (val && val !== "__create__" && val !== "__none__") {
      const picked = instructors.find((i) => i.id === val);
      if (picked) {
        setInviteName(picked.full_name);
        if (picked.email) setInviteEmail(picked.email);
      }
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviting(true);
    setFeedback(null);
    const isInstRole = inviteRole === "instructor";
    const createInst = isInstRole && inviteInstructorMode === "__create__";
    const linkedInstId =
      isInstRole &&
      inviteInstructorMode !== "__create__" &&
      inviteInstructorMode !== "__none__"
        ? inviteInstructorMode
        : undefined;

    const res = await inviteAcademyMemberAction({
      email: inviteEmail,
      full_name: inviteName,
      role: inviteRole,
      instructor_id: linkedInstId,
      create_instructor: createInst,
    });
    setInviting(false);
    if (res.ok) {
      setInviteEmail("");
      setInviteName("");
      setInviteInstructorMode("__create__");
      setFeedback({ type: "success", text: res.message ?? "Invitación creada." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo invitar." });
    }
  }

  async function handleRevokeInvite(id: string) {
    setFeedback(null);
    const res = await revokeAcademyInvitationAction(id);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Revocada." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al revocar." });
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
            Personal e instructores pertenecientes exclusivamente a{" "}
            <strong>{academyName}</strong>.
          </p>
        </div>
        {isAdmin ? (
          <button type="button" onClick={() => openNew()} className="btn-primary">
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
          <Shield className="h-4 w-4" /> Usuarios de esta Academia (
          {memberships.length})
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
                <button
                  type="button"
                  onClick={() => openNew()}
                  className="btn-primary"
                >
                  <Plus className="h-4 w-4" /> Registrar instructor
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {instructors.map((inst) => {
              const linkedMember = memberships.find(
                (m) => m.profile_id === inst.profile_id
              );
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

                    <div className="flex items-center justify-between text-xs text-slate-600 pt-1 gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3.5 w-3.5 text-sky-600" />
                        <strong>{classCounts[inst.id] ?? 0}</strong> clases asignadas
                      </span>
                      {linkedMember ? (
                        <StatusBadge tone="indigo">
                          <CheckCircle2 className="h-3 w-3" />{" "}
                          {linkedMember.profile.email}
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="neutral">Sin cuenta vinculada</StatusBadge>
                      )}
                    </div>
                  </div>

                  {isAdmin ? (
                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                      {!linkedMember ? (
                        <button
                          type="button"
                          disabled={quickInvitingId === inst.id}
                          onClick={() => void handleQuickInviteInstructor(inst)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 border border-sky-200 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 transition cursor-pointer disabled:opacity-50"
                        >
                          <MailPlus className="h-3.5 w-3.5" />
                          {quickInvitingId === inst.id
                            ? "Enviando..."
                            : inst.email
                              ? "Invitar y vincular"
                              : "Vincular cuenta"}
                        </button>
                      ) : null}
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
        <div className="space-y-5">
          {isAdmin ? (
            <form onSubmit={handleInvite} className="card p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Invitar miembro al equipo de {academyName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Si eliges rol <strong>Instructor</strong>, puedes vincularlo con una ficha de instructor existente o crear su ficha automáticamente.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="label-field">Rol en esta academia *</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as UserRole)}
                    className="input-field"
                  >
                    <option value="instructor">Instructor</option>
                    <option value="reception">Recepción</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>

                {inviteRole === "instructor" ? (
                  <div>
                    <label className="label-field">Ficha de instructor</label>
                    <select
                      value={inviteInstructorMode}
                      onChange={(e) =>
                        handleInviteInstructorSelect(e.target.value)
                      }
                      className="input-field"
                    >
                      <option value="__create__">
                        + Crear ficha automáticamente
                      </option>
                      {unlinkedInstructors.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          Vincular: {inst.full_name}
                        </option>
                      ))}
                      <option value="__none__">Sin vincular ficha todavía</option>
                    </select>
                  </div>
                ) : null}

                <div>
                  <label className="label-field">
                    Nombre completo{" "}
                    {inviteRole === "instructor" &&
                    inviteInstructorMode === "__create__"
                      ? "*"
                      : "(opcional)"}
                  </label>
                  <input
                    type="text"
                    required={
                      inviteRole === "instructor" &&
                      inviteInstructorMode === "__create__"
                    }
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Ej. Carlos Méndez"
                    className="input-field"
                  />
                </div>

                <div>
                  <label className="label-field">Correo a invitar *</label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="instructor@academia.com"
                    className="input-field"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={inviting}
                  className="btn-primary"
                >
                  <MailPlus className="h-4 w-4" />
                  {inviting ? "Invitando..." : "Invitar y vincular miembro"}
                </button>
              </div>
            </form>
          ) : null}

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Usuario</th>
                    <th className="px-4 py-3 text-left">Correo</th>
                    <th className="px-4 py-3 text-left">Rol en academia</th>
                    <th className="px-4 py-3 text-left">Ficha de instructor</th>
                    <th className="px-4 py-3 text-left">Estado</th>
                    {isAdmin ? (
                      <th className="px-4 py-3 text-right">Gestión</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {memberships.map((m) => {
                    const isSelf = m.profile_id === currentUserId;
                    const busy = memberSavingId === m.id;
                    const linkedInst = instructors.find(
                      (i) => i.profile_id === m.profile_id
                    );
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {m.profile.full_name || "Sin nombre"}{" "}
                          {isSelf ? (
                            <span className="text-xs font-normal text-sky-700">
                              (Tú)
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {m.profile.email}
                        </td>
                        <td className="px-4 py-3">
                          {isAdmin ? (
                            <select
                              value={m.role}
                              disabled={busy}
                              onChange={(e) =>
                                handleUpdateMember(
                                  m,
                                  e.target.value as UserRole,
                                  m.status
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
                              {ROLE_LABELS[m.role]}
                            </StatusBadge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {linkedInst ? (
                            <StatusBadge tone="indigo">
                              <UserCheck className="h-3 w-3" />{" "}
                              {linkedInst.full_name}
                            </StatusBadge>
                          ) : isAdmin && m.role === "instructor" ? (
                            <button
                              type="button"
                              onClick={() => openNew(m)}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100 cursor-pointer"
                            >
                              <Link2 className="h-3 w-3" /> Crear ficha
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            tone={
                              m.status === "active"
                                ? "emerald"
                                : m.status === "suspended"
                                  ? "amber"
                                  : "rose"
                            }
                          >
                            {m.status === "active"
                              ? "Activo"
                              : m.status === "suspended"
                                ? "Suspendido"
                                : "Revocado"}
                          </StatusBadge>
                        </td>
                        {isAdmin ? (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleUpdateMember(
                                  m,
                                  m.role,
                                  m.status === "active" ? "suspended" : "active"
                                )
                              }
                              className={`text-xs font-semibold px-3 py-1.5 rounded-lg border cursor-pointer ${
                                m.status === "active"
                                  ? "border-rose-200 text-rose-700 hover:bg-rose-50"
                                  : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                              }`}
                            >
                              {busy
                                ? "..."
                                : m.status === "active"
                                  ? "Suspender"
                                  : "Reactivar"}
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

          {isAdmin && invitations.length > 0 ? (
            <div className="card p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Invitaciones pendientes ({invitations.length})
              </h3>
              <div className="divide-y divide-slate-100">
                {invitations.map((inv) => {
                  const instName = inv.instructor_id
                    ? instructors.find((i) => i.id === inv.instructor_id)
                        ?.full_name
                    : null;
                  return (
                    <div
                      key={inv.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">
                          {inv.email}
                        </span>{" "}
                        · Rol: <strong>{ROLE_LABELS[inv.role]}</strong>
                        {instName ? (
                          <>
                            {" "}
                            · Ficha: <strong>{instName}</strong>
                          </>
                        ) : null}{" "}
                        · Vence {formatDate(inv.expires_at)}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevokeInvite(inv.id)}
                        className="text-rose-600 font-semibold hover:underline cursor-pointer"
                      >
                        Revocar invitación
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Modal Instructor */}
      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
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
              {/* Top User Account Picker — selecting auto-fills name, email, phone */}
              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-2.5">
                <label className="label-field mb-0 text-sky-900">
                  Seleccionar persona / usuario de {academyName} (opcional)
                </label>
                <select
                  value={profileId}
                  onChange={(e) => handleSelectAccountInModal(e.target.value)}
                  className="input-field bg-white"
                >
                  <option value="">
                    Persona nueva (escribir datos abajo)
                  </option>
                  {memberships.map((m) => {
                    const otherLinked = instructors.find(
                      (i) => i.profile_id === m.profile_id && i.id !== editing?.id
                    );
                    return (
                      <option
                        key={m.profile_id}
                        value={m.profile_id}
                        disabled={Boolean(otherLinked)}
                      >
                        {m.profile.full_name || m.profile.email} —{" "}
                        {m.profile.email} ({ROLE_LABELS[m.role]})
                        {otherLinked
                          ? ` [ya vinculado a ${otherLinked.full_name}]`
                          : ""}
                      </option>
                    );
                  })}
                </select>
                <p className="text-[11px] text-sky-900/80">
                  Al elegir un usuario existente, se rellenan automáticamente su nombre, correo y teléfono, y podrá ver sus clases y pasar lista con su cuenta.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="label-field">Nombre completo *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Carlos Méndez"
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
                  <label className="label-field">Correo electrónico</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="instructor@correo.com"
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
              </div>

              {!profileId ? (
                <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={sendInvite}
                    disabled={!email.trim()}
                    onChange={(e) => setSendInvite(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600 mt-0.5"
                  />
                  <span className="text-xs text-emerald-950 leading-relaxed">
                    <strong>
                      Invitar y vincular cuenta automáticamente por correo
                    </strong>
                    <br />
                    {email.trim()
                      ? `Al guardar se enviará invitación con rol Instructor a ${email.trim()} y quedará vinculado a esta ficha.`
                      : "Escribe un correo electrónico arriba para habilitar la invitación automática."}
                  </span>
                </label>
              ) : null}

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
