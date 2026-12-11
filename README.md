# Academia de Natación — Sistema Web de Administración

Aplicación web full-stack en español, adaptable a computadora, tablet y celular, para la operación diaria de una academia de natación. Construida con **Next.js 16 (App Router, TypeScript)**, **Tailwind CSS v4** y **Supabase (Auth, PostgreSQL 17, RLS y funciones RPC transaccionales)**, lista para despliegue en **Vercel**.

---

## Funcionalidades implementadas

- **Panel Principal (`/dashboard`)**: resumen del día y del mes con clases programadas para hoy, asistencias vs. ausencias, alumnos activos, ingresos cobrados del mes, alertas de saldo bajo y paquetes próximos a vencer (con procesamiento de paquetes vencidos).
- **Alumnos y Responsables (`/alumnos` y `/alumnos/[id]`)**: alta, edición, búsqueda, filtros por estado/nivel/saldo bajo, registro de uno o más responsables para alumnos menores de edad, ficha integral con historial y desactivación segura sin borrar registros históricos.
- **Paquetes y Saldo de Clases (`/paquetes`)**: catálogo de paquetes (minutos/horas, precio opcional, vigencia opcional), asignación a alumnos con registro opcional de pago, ajustes/devoluciones/vencimientos manuales auditados y un **historial inmutable de movimientos de saldo** (`balance_movements`).
- **Horarios y Clases (`/clases`)**: vistas de **calendario semanal** y **lista**, filtros por fecha, instructor, nivel y estado, prevención de horarios inválidos y traslapes del mismo instructor, control atómico de cupo en inscripciones/cancelaciones, y **reglas de recurrencia semanal** con generación sin duplicados y edición de excepciones.
- **Control de Asistencia (`/asistencia`)**: pase de lista por clase con estados configurables (`Presente`, `Tarde`, `Ausente`, `Cancelación a tiempo`, `Cancelación tardía`, `Justificada`), cálculo automático de minutos a descontar según reglas centralizadas, protección contra doble cobro al volver a guardar, y registro automático de ajuste o devolución cuando se corrige una asistencia previa.
- **Instructores y Usuarios (`/instructores`)**: administración de instructores (especialidades, disponibilidad semanal, clases asignadas y vinculación con cuenta de usuario) y gestión de permisos con **Supabase Auth** por rol (`Administrador`, `Recepción`, `Instructor`).
- **Pagos Manuales (`/pagos`)**: registro manual de pagos asociados a alumnos y paquetes (sin pasarela de cobro en línea), con fecha, monto, método, estado (`Pagado`, `Pendiente`, `Cancelado`, `Reembolsado`) y referencia opcional.
- **Reportes y Exportación CSV (`/reportes`)**: reportes filtrables por rango de fechas para asistencias, saldos, paquetes asignados, pagos registrados y actividad por instructor, con descarga directa a **CSV (UTF-8 con BOM)** compatible con Excel.
- **Configuración Centralizada (`/configuracion`)**: datos de la academia, duración predeterminada, moneda, zona horaria, umbral de saldo bajo, días de aviso de vencimiento, política de cancelación, permiso de saldo negativo, reglas de consumo por estado de asistencia, niveles de natación y gestión de **datos de demostración aislados** (`is_demo = true`).

---

## Supuestos de negocio configurables

Todas estas reglas se centralizan en la tabla `academy_settings` y pueden ajustarse desde `/configuracion`:

| Regla | Valor predeterminado | Configurable |
| --- | --- | --- |
| Duración estándar de clase | 60 minutos | Sí |
| Umbral de alerta de saldo bajo | 120 minutos (2 horas) | Sí |
| Ventana de alerta de paquetes por vencer | 7 días | Sí |
| Anticipación mínima para cancelación sin cobro | 12 horas | Sí |
| Permitir saldo negativo | No (bloquea descuento si no hay saldo suficiente) | Sí |
| Consumo por estado de asistencia | Descuenta 100% en Presente, Tarde, Ausente y Cancelación tardía; 0% en Cancelación a tiempo y Justificada | Sí (porcentaje y activación por estado) |
| Moneda y zona horaria | `USD` y `America/Mexico_City` | Sí |
| Primer usuario registrado | Se activa automáticamente como `admin`; registros posteriores quedan inactivos como `instructor` hasta que un administrador los active y asigne su rol | Controlado en trigger SQL |

---

## Requisitos previos

- Node.js 20 o superior (`npm` 10+)
- Un proyecto de **Supabase** (PostgreSQL + Auth)
- Cuenta de **Vercel** para despliegue en producción

---

## Variables de entorno

Copia `.env.example` a `.env.local` para desarrollo local y configura las mismas variables en Vercel. **Nunca subas claves reales ni la clave `service_role` al repositorio ni al cliente.**

```env
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> Nota: El cliente acepta `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (recomendada) o, por compatibilidad, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

---

## Migraciones de base de datos (Supabase)

Las migraciones SQL versionadas se encuentran en [`supabase/migrations/`](./supabase/migrations):

1. `202612110001_initial_schema.sql` — Tablas principales, restricciones, índices, prevención de traslapes de horario, protección contra escalación de rol e inmutabilidad del historial de saldo.
2. `202612110002_rls_policies.sql` — Funciones auxiliares y políticas **Row Level Security (RLS)** en todas las tablas según rol (`admin`, `reception`, `instructor`).
3. `202612110003_business_rpcs.sql` — Funciones transaccionales atómicas (`assign_package_to_student`, `adjust_student_balance`, `process_expired_packages`, `enroll_student_in_class`, `cancel_class_enrollment`, `generate_recurring_classes`, `record_attendance`).
4. `202612110004_demo_data_rpcs.sql` — Funciones exclusivas de administrador `seed_demo_data()` y `clear_demo_data()` con etiqueta `is_demo = true`.
5. `202612110005_harden_rpc_grants.sql` — Revocación de permisos `EXECUTE` al rol `anon`/`PUBLIC` en funciones `SECURITY DEFINER`.

Si necesitas aplicarlas manualmente en otro proyecto de Supabase, ejecútalas en orden desde el **SQL Editor** de Supabase o mediante Supabase CLI (`supabase db push`).

---

## Ejecución local

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar variables de entorno locales
cp .env.example .env.local
# Edita .env.local con la URL y clave pública de tu proyecto Supabase

# 3. Iniciar servidor de desarrollo
npm run dev
```

Abre `http://localhost:3000`:

1. Si la base de datos aún no tiene usuarios, ve a **`/registro`** para crear la cuenta del **Administrador inicial** (se activa automáticamente).
2. En Supabase Dashboard → **Authentication → URL Configuration**, agrega `http://localhost:3000/auth/callback` (y en producción `https://tu-dominio.vercel.app/auth/callback`) como Redirect URL.
3. Si deseas probar la aplicación con ejemplos realistas sin mezclarlos con datos reales, entra a **Configuración → Datos de demostración aislados** y pulsa **Cargar datos de demostración**. Podrás eliminarlos con un clic cuando termines.

---

## Scripts disponibles

```bash
npm run dev        # Servidor de desarrollo
npm run typecheck  # Verificación estricta de TypeScript (tsc --noEmit)
npm run lint       # Verificación ESLint
npm run build      # Compilación optimizada de producción
npm run start      # Servidor de producción local
```

---

## Despliegue en Vercel

1. Sube este repositorio a GitHub (`https://github.com/negotechni/academia-de-natacion.git`).
2. En [Vercel](https://vercel.com/new), importa el repositorio `negotechni/academia-de-natacion` (el framework Next.js se detecta automáticamente junto con `vercel.json`).
3. En **Project Settings → Environment Variables**, agrega:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `NEXT_PUBLIC_APP_URL` (la URL final de tu proyecto en Vercel, por ejemplo `https://academia-de-natacion.vercel.app`)
4. Haz clic en **Deploy**.
5. Una vez desplegado, añade `https://tu-dominio.vercel.app/auth/callback` en **Supabase → Authentication → URL Configuration → Redirect URLs** y actualiza el **Site URL**.
