# Academia de Natación — Plataforma Multi-Academia y Superadministración

Aplicación web full-stack en español, adaptable a computadora, tablet y celular, para operar **múltiples academias de natación independientes** sobre una misma plataforma con aislamiento estricto por academia y un **Panel Global de Superadministración** exclusivo para `negotechni@gmail.com`.

Construida con **Next.js 16 (App Router, TypeScript)**, **Tailwind CSS v4** y **Supabase (Auth, PostgreSQL 17, RLS multi-academia y funciones RPC transaccionales)**, desplegada en **Vercel**.

---

## Arquitectura Multi-Academia y Roles

La plataforma separa estrictamente el **rol global de superadministrador** de los **roles internos de cada academia**:

| Nivel | Rol | Alcance |
| --- | --- | --- |
| **Plataforma (Global)** | `Superadmin` (`profiles.is_superadmin = true`) | Acceso exclusivo a `/superadmin`. Crea/edita/suspende/archiva academias, invita o crea usuarios con rol en una academia, suspende cuentas globales, revoca sesiones y consulta la auditoría inmutable. |
| **Academia** | `Administrador` (`academy_memberships.role = 'admin'`) | Gestiona exclusivamente su propia academia (`academy_id`): alumnos, paquetes, clases, asistencia, instructores, pagos, reportes, configuración y miembros de esa academia. Nunca puede ver ni modificar otra academia ni entrar a `/superadmin`. |
| **Academia** | `Recepción` (`academy_memberships.role = 'reception'`) | Operación diaria dentro de su academia: alumnos, paquetes, clases, inscripciones, asistencia, pagos y reportes. |
| **Academia** | `Instructor` (`academy_memberships.role = 'instructor'`) | Acceso limitado a sus propias clases asignadas, alumnos inscritos y pase de lista dentro de su academia. |
| **Portal Cliente** | `Cliente / Responsable` (`client_student_links`) | Acceso exclusivo a `/portal`. Consulta y gestiona únicamente las fichas de alumnos vinculadas a su cuenta (titular o padre/madre/responsable de uno o varios menores), su saldo, reservas y cancelaciones. No ve otros alumnos ni otras academias. |

### Aislamiento de datos
- Todas las tablas operativas (`academy_settings`, `students`, `guardians`, `instructors`, `packages`, `student_packages`, `balance_movements`, `class_recurrence_rules`, `classes`, `class_enrollments`, `attendances`, `payments`) tienen columna `academy_id NOT NULL`.
- Las políticas **Row Level Security (RLS)** en Supabase y todas las funciones RPC / Server Actions validan `academy_id = public.current_academy_id()` y el estado activo de la academia y del usuario.
- Al **suspender** una academia, el acceso de sus usuarios queda bloqueado inmediatamente tanto en RLS como en el servidor (`/academia-suspendida`), conservando 100% de sus datos e historial intactos.
- Los usuarios que pertenezcan a varias academias activas disponen de un selector de academia en la barra lateral (`switch_active_academy`).

---

## Funcionalidades implementadas

### Consola Global de Superadministración (`/superadmin`)
- **Academias**: crear y editar academias (con administrador inicial opcional), métricas agregadas por academia, suspender/reactivar con motivo obligatorio, **archivar (eliminación lógica preferente)** para preservar el historial y eliminación física permitida únicamente si la academia está completamente vacía (con doble confirmación por slug).
- **Usuarios y accesos**: consultar usuarios de toda la plataforma, estado global (`Activo`/`Suspendido`), membresías por academia, asignar o editar roles por academia, suspender/reactivar usuario globalmente y **revocar sesiones activas**.
- **Invitaciones y creación de usuarios**: invitar usuarios por correo con rol preasignado a una academia o crear perfil con contraseña temporal (exigiendo cambio obligatorio al primer acceso en `/cambiar-contrasena`).
- **Auditoría administrativa inmutable (`platform_audit_logs`)**: historial protegido por trigger contra edición/eliminación que registra quién hizo cada acción, qué cambió (`antes`/`después`), motivo y fecha, con filtros y exportación a CSV.
- **Protecciones de integridad**: impide dejar una academia activa sin al menos un administrador activo, impide suspender o degradar al último superadmin activo e impide la auto-suspensión accidental.

### Módulos operativos por academia
- **Panel Principal (`/dashboard`)**: clases hoy, asistencias vs. ausencias, alumnos activos, ingresos del mes, alertas de saldo bajo y paquetes próximos a vencer.
- **Alumnos y Responsables (`/alumnos` y `/alumnos/[id]`)**: CRUD, responsables para menores de edad, ficha integral e historial conservado al desactivar.
- **Paquetes y Saldo de Clases (`/paquetes`)**: catálogo, asignación con pago manual opcional, ajustes auditados y libro mayor inmutable (`balance_movements`).
- **Horarios y Clases (`/clases`)**: calendario semanal, vista lista, recurrencia semanal sin duplicados, excepciones e inscripciones con bloqueo atómico de cupo.
- **Asistencia (`/asistencia`)**: pase de lista conectado a reglas configurables de consumo, con elección entre **duración programada de la clase** o **tiempo real asistido (minutos)**, registro de quién pasó lista, cuándo y qué movimiento de saldo generó; idempotente (sin doble cobro) y con ajustes/devoluciones auditadas al corregir.
- **Acceso al Portal de Clientes (`/acceso-clientes`)**:
  - **Invitación del administrador**: genera enlaces seguros de un solo uso y con vencimiento (`/activar?token=...`) vinculados a una o varias fichas de alumno. El cliente verifica su correo y define su propia contraseña (el administrador nunca define ni ve su contraseña). Permite reenviar (rotando el token) y revocar invitaciones.
  - **Solicitudes de registro (`/solicitar/[slug]`)**: enlace público específico por academia. Las solicitudes quedan en estado `Pendiente` sin acceso a datos ni reservas hasta que administración o recepción las apruebe y las vincule a una ficha nueva o existente.
  - **Separación cuenta ↔ alumno**: nunca se vincula automáticamente una cuenta por coincidencia de nombre o correo; siempre requiere invitación verificada o aprobación explícita.
- **Portal de Clientes (`/portal`)**:
  - Selector de perfil para padres/madres/responsables que gestionan varios alumnos menores.
  - Resumen del paquete activo y gráfico comparativo de tiempo usado vs. disponible (por ejemplo, *"3 h 30 min disponibles de 8 h"*).
  - Calendario de clases disponibles (30 días) con horario, instructor, nivel, cupos, lista de espera opcional, prevención de duplicados/sobrecupos/niveles incompatibles y regla visible antes de confirmar.
  - Regla de cancelación configurable por academia (inicialmente **24 horas** calculadas en la zona horaria IANA de la academia) y política configurable para cancelación tardía y ausencias (consumir o conservar crédito).
  - Historial de reservas, asistencias, cancelaciones y movimientos de saldo, más edición segura de datos de contacto.
- **Instructores y Usuarios (`/instructores`)**: gestión de instructores, miembros e invitaciones acotadas a la academia actual.
- **Pagos Manuales (`/pagos`)**, **Reportes con exportación CSV (`/reportes`)** y **Configuración centralizada con datos demo aislados (`/configuracion`)**.

---

## Aprovisionamiento seguro del Superadmin inicial (`negotechni@gmail.com`)

**Nunca se incluyen contraseñas en el código, migraciones, repositorio ni registros.** El trigger `handle_new_user()` reconoce automáticamente a `negotechni@gmail.com` como superadministrador global al crearse su cuenta en Supabase Auth.

Puedes aprovisionarlo de forma segura por cualquiera de estas **3 vías**:

### Opción 1 (Recomendada y directa): Invitación desde Supabase Dashboard
1. Entra a **Supabase Dashboard → Authentication → Users → Add user → Invite user**.
2. Ingresa `negotechni@gmail.com` y envía la invitación.
3. En **Authentication → URL Configuration**, asegúrate de tener:
   - **Site URL**: `https://academia-de-natacion.vercel.app`
   - **Redirect URLs**:
     - `https://academia-de-natacion.vercel.app/auth/callback`
     - `https://academia-de-natacion.vercel.app/activar`
     - `https://academia-de-natacion.vercel.app/activar**`
4. Al abrir el enlace de invitación, el usuario establece su propia contraseña y entra directamente a `/superadmin`.

### Configuración recomendada en Supabase Auth para el Portal de Clientes
- **Authentication → Providers → Email**: mantener habilitado **Confirm email** para garantizar que cada cliente verifique su correo antes de activar su vínculo en `/activar`.
- **Authentication → URL Configuration**: agregar `https://academia-de-natacion.vercel.app/activar` y `https://academia-de-natacion.vercel.app/auth/callback` en **Redirect URLs**.
- **Authentication → Attack Protection**: se recomienda activar **Leaked Password Protection** para evitar contraseñas comprometidas.
- **Envío automático de invitaciones (opcional)**: si configuras `SUPABASE_SERVICE_ROLE_KEY` en Vercel (solo servidor), al crear o reenviar una invitación desde `/acceso-clientes` el sistema intenta enviar también el correo de invitación oficial y siempre entrega además el enlace seguro de un solo uso para compartir por WhatsApp o correo interno.

### Opción 2: Endpoint protegido de aprovisionamiento (`POST /api/superadmin/bootstrap`)
1. Configura en **Vercel → Settings → Environment Variables** (como variables secretas solo de servidor, sin prefijo `NEXT_PUBLIC_`):
   - `SUPABASE_SERVICE_ROLE_KEY` (clave `service_role` / `sb_secret_...` de Supabase)
   - `SUPERADMIN_BOOTSTRAP_SECRET` (cadena aleatoria segura de al menos 24 caracteres)
2. Ejecuta una única solicitud HTTPS autenticada:
   ```bash
   curl -X POST https://academia-de-natacion.vercel.app/api/superadmin/bootstrap \
     -H "Authorization: Bearer TU_SUPERADMIN_BOOTSTRAP_SECRET"
   ```
3. Esto enviará un correo oficial de invitación de Supabase Auth a `negotechni@gmail.com` y marcará `must_change_password = true` para exigir el establecimiento de contraseña en `/cambiar-contrasena`.

### Opción 3: Registro verificado por correo en `/registro`
1. Con confirmación de correo habilitada en Supabase Auth, registra `negotechni@gmail.com` en `https://academia-de-natacion.vercel.app/registro`.
2. Confirma el correo desde la bandeja de entrada de `negotechni@gmail.com` e inicia sesión.

---

## Cómo administrar el acceso de cada academia

1. **Desde `/superadmin`**:
   - Crea una academia nueva e indica opcionalmente el correo de su **Administrador inicial**.
   - Si `SUPABASE_SERVICE_ROLE_KEY` está configurada en Vercel, Supabase enviará el correo de invitación automáticamente (y también habilita la creación con contraseña temporal que exige cambio obligatorio en `/cambiar-contrasena` y el cierre inmediato global de sesiones).
   - Si no has configurado `SUPABASE_SERVICE_ROLE_KEY`, la invitación queda preautorizada en `academy_invitations`: en cuanto el usuario se registre en `/registro` con ese correo, quedará vinculado y activo automáticamente en su academia con el rol asignado.
   - Para bloquear una academia sin perder datos, pulsa **Suspender** (con motivo auditado). Para retirarla conservando el historial, pulsa **Archivar**.
2. **Desde cada academia (`/instructores → Usuarios de esta Academia`)**:
   - El administrador de una academia puede invitar personal (`Recepción`, `Instructor`, `Administrador`) y cambiar roles o suspender miembros **únicamente dentro de su propia academia**.

---

## Variables de entorno

Copia `.env.example` a `.env.local` para desarrollo local y configúralas en Vercel:

```env
# Públicas (cliente y servidor)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
NEXT_PUBLIC_APP_URL=https://academia-de-natacion.vercel.app

# Exclusivas de servidor (NUNCA en cliente ni en Git)
SUPABASE_SERVICE_ROLE_KEY=
SUPERADMIN_BOOTSTRAP_SECRET=
```

---

## Migraciones SQL versionadas (`supabase/migrations/`)

1. `202612110001_initial_schema.sql` — Esquema inicial, triggers de horario e inmutabilidad de saldo.
2. `202612110002_rls_policies.sql` — Políticas RLS iniciales.
3. `202612110003_business_rpcs.sql` — RPCs transaccionales de operación diaria.
4. `202612110004_demo_data_rpcs.sql` — Carga/limpieza aislada de datos `[DEMO]`.
5. `202612110005_harden_rpc_grants.sql` — Restricción de permisos `EXECUTE` en RPCs.
6. `202612110006_grant_table_privileges.sql` — Permisos base `GRANT` para el rol `authenticated`.
7. `202612120001_multi_tenant_schema.sql` — Tablas `academies`, `academy_memberships`, `academy_invitations`, `platform_audit_logs`, extensión de `profiles`, `academy_id` en todas las tablas operativas y migración sin pérdida de datos existentes.
8. `202612120002_multi_tenant_rls.sql` — Políticas RLS estrictamente aisladas por `academy_id` y separación del rol global `is_superadmin()`.
9. `202612120003_multi_tenant_rpcs.sql` — RPCs operativas acotadas por academia + RPCs auditadas de superadministración.
10. `202612120004_client_portal_schema.sql` — Tablas `client_student_links`, `client_invitations`, `client_registration_requests` y campos configurables de cancelación (24 h), lista de espera, compatibilidad de nivel y modo de tiempo en asistencia.
11. `202612120005_client_portal_rls.sql` — Políticas RLS estrictas para cuentas de cliente/responsable (aisladas por vínculo verificado y academia activa) + permisos base `GRANT`.
12. `202612120006_client_portal_rpcs.sql` — RPCs públicas seguras (`/solicitar/[slug]`, inspección de token) y transaccionales de invitaciones, solicitudes, reservas, lista de espera, cancelaciones por zona horaria y asistencia con duración programada vs. tiempo real.
13. `202612120007_safe_timezone_helper.sql` — Helper `safe_academy_timezone()` para evitar errores de zona horaria IANA inválida en reservas y cancelaciones.
14. `202612120008_fix_client_book_class_insert.sql` — Corrección de inserción atómica en `client_book_class`.
15. `202612120009_fix_enroll_student_in_class.sql` — Corrección de inserción atómica en `enroll_student_in_class`.

---

## Desarrollo local y despliegue

```bash
npm install
cp .env.example .env.local
npm run dev
```

Verificaciones antes de desplegar:

```bash
npm run typecheck
npm run lint
npm run build
```
