"use client";

import Link from "next/link";
import {
  CalendarDays,
  CheckSquare,
  CreditCard,
  Package,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { useViewMode } from "@/components/ui/ViewModeProvider";
import type { UserRole } from "@/lib/types";

export function DashboardEasyQuickActions({
  role,
  todayClassesCount,
  lowBalanceCount,
}: {
  role: UserRole;
  todayClassesCount: number;
  lowBalanceCount: number;
}) {
  const { easyMode, setEasyMode } = useViewMode();
  const canManageFinance = role !== "instructor";

  if (!easyMode) {
    return null;
  }

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-emerald-950">
          <Sparkles className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-base leading-snug">
              Modo Fácil activado
            </p>
            <p className="text-sm text-emerald-900">
              Botones grandes, texto más claro y accesos directos abajo para usar sin complicaciones.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEasyMode(false)}
          className="btn-secondary shrink-0 text-sm"
        >
          Volver a Vista Completa
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <Link
          href="/asistencia"
          className="flex items-center gap-4 rounded-2xl bg-emerald-600 text-white p-5 shadow-sm hover:bg-emerald-700 active:bg-emerald-800 transition min-h-[88px]"
        >
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20">
            <CheckSquare className="h-8 w-8" />
          </div>
          <div className="min-w-0">
            <p className="text-lg font-extrabold leading-tight">
              Pasar lista de hoy
            </p>
            <p className="text-sm text-emerald-100 mt-0.5">
              {todayClassesCount === 1
                ? "1 clase programada hoy"
                : `${todayClassesCount} clases programadas hoy`}
            </p>
          </div>
        </Link>

        {canManageFinance ? (
          <Link
            href="/pagos"
            className="flex items-center gap-4 rounded-2xl bg-teal-600 text-white p-5 shadow-sm hover:bg-teal-700 active:bg-teal-800 transition min-h-[88px]"
          >
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20">
              <CreditCard className="h-8 w-8" />
            </div>
            <div className="min-w-0">
              <p className="text-lg font-extrabold leading-tight">
                Registrar cobro / pago
              </p>
              <p className="text-sm text-teal-100 mt-0.5">
                Anotar un pago en efectivo o transferencia
              </p>
            </div>
          </Link>
        ) : (
          <Link
            href="/clases"
            className="flex items-center gap-4 rounded-2xl bg-sky-600 text-white p-5 shadow-sm hover:bg-sky-700 active:bg-sky-800 transition min-h-[88px]"
          >
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20">
              <CalendarDays className="h-8 w-8" />
            </div>
            <div className="min-w-0">
              <p className="text-lg font-extrabold leading-tight">
                Ver mis clases
              </p>
              <p className="text-sm text-sky-100 mt-0.5">
                Horarios y alumnos inscritos
              </p>
            </div>
          </Link>
        )}

        {canManageFinance ? (
          <Link
            href="/alumnos?nuevo=1"
            className="flex items-center gap-4 rounded-2xl bg-indigo-600 text-white p-5 shadow-sm hover:bg-indigo-700 active:bg-indigo-800 transition min-h-[88px]"
          >
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20">
              <UserPlus className="h-8 w-8" />
            </div>
            <div className="min-w-0">
              <p className="text-lg font-extrabold leading-tight">
                Registrar nuevo alumno
              </p>
              <p className="text-sm text-indigo-100 mt-0.5">
                Crear ficha nueva o buscar alumnos
              </p>
            </div>
          </Link>
        ) : (
          <Link
            href="/alumnos"
            className="flex items-center gap-4 rounded-2xl bg-indigo-600 text-white p-5 shadow-sm hover:bg-indigo-700 active:bg-indigo-800 transition min-h-[88px]"
          >
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20">
              <Users className="h-8 w-8" />
            </div>
            <div className="min-w-0">
              <p className="text-lg font-extrabold leading-tight">
                Ver alumnos
              </p>
              <p className="text-sm text-indigo-100 mt-0.5">
                Consultar contactos y niveles
              </p>
            </div>
          </Link>
        )}

        {canManageFinance ? (
          <Link
            href="/paquetes"
            className="flex items-center gap-4 rounded-2xl bg-sky-700 text-white p-5 shadow-sm hover:bg-sky-800 active:bg-sky-900 transition min-h-[88px]"
          >
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20">
              <Package className="h-8 w-8" />
            </div>
            <div className="min-w-0">
              <p className="text-lg font-extrabold leading-tight">
                Agregar horas / paquete
              </p>
              <p className="text-sm text-sky-100 mt-0.5">
                {lowBalanceCount > 0
                  ? `${lowBalanceCount} alumno(s) con pocas horas`
                  : "Asignar clases o recargar saldo"}
              </p>
            </div>
          </Link>
        ) : null}
      </div>
    </section>
  );
}
