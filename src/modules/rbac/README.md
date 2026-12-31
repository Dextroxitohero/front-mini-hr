# `src/modules/rbac` — 05-rbac (frontend)

Roles de sistema y personalizables (FE-05-001), acciones Editar/Eliminar por fila (FE-05-007), formulario de creación/edición de rol de tenant (FE-05-002), matriz de permisos (FE-05-003), asignación de roles a membresías (FE-05-004) y auditoría de cambios (FE-05-006). Contrato: `contracts/API.md` §11 (**`propuesto`**).
Toda la autorización de la UI es **solo UX**: el backend valida cada petición (spec regla 1).

## Estructura

| Ruta | Contenido |
|---|---|
| `api/types.ts` | Tipos §11.1 (`Role`, `Permission`, `AuthorizationContext`, …) y códigos `RBAC_*` (§11.3). |
| `api/rbac-api.ts` | Interfaz `RbacApi` + `createRestRbacApi(client)` (real, cliente REST de `@/shared/api`): `GET`/`POST /roles`, `GET`/`PATCH`/`DELETE /roles/{roleId}`, `PUT /roles/{roleId}/permissions`, `GET`/`POST`/`DELETE /role-assignments`, permisos. |
| `api/data-source.ts` | `RBAC_DATA_SOURCE` (`'mock'` por defecto) y latencia del mock. |
| `mocks/` | `createMockRbacApi` (backend en memoria) y fixtures tipados, incluidos envelopes de error. |
| `context/` | `RbacApiProvider` / `useRbacApi`: inyección del adaptador; `mock-availability.ts`: puerta de build del mock. |
| `hooks/` | `useEffectivePermissions` (consulta `GET /permissions/effective`), `usePermissionsGate` (carga, error o contexto para una pantalla), `useRbacPermissionKeys` (claves del ámbito activo), `useRolesList` (`GET /roles`, cursor §6), `useCreateRole`, `useUpdateRole`/`useDeleteRole` (mutaciones; editar/eliminar rechazan roles `system` sin llamar al adaptador). |
| `pages/` | `RolesPage` (estados), `RolesTable` (`DataTable` + columna Acciones + `ConfirmDialog`), `RolesAuditPage`. |
| `components/RoleForm.tsx`, `components/role-form-validation.ts` | Formulario crear/editar (FE-05-002) con `FormField`; validación de cliente y mapeo de errores del servidor a campos. |

`RbacApiProvider` se monta una sola vez por ámbito, por encima del layout y dentro de `RequireAccess`
(`src/app/router/ProtectedArea.tsx`, FE-05-008): el menú y las páginas comparten adaptador y consulta de permisos. El menú
filtra sus entradas por `permission` (`src/app/layouts/nav.ts`); es solo UX, cada página vuelve a comprobar el permiso.

Rutas: `/app/roles` y `/app/roles/auditoria` (tenant, `tenant_admin`) y `/admin/roles` (plataforma, `superadmin`), detrás de
`RequireAccess`. Dentro, la tabla exige el permiso de lectura de roles **del ámbito del contexto**
(§11.2, ADR-008: claves únicas por ámbito): `roles:read` en tenant y `platform-roles:read` en plataforma
(`rolesReadPermission(scope)`).

## Permisos en la UI: `usePermission` y `<Can>` (FE-05-005)

**Solo UX, no es seguridad.** Ocultan o deshabilitan acciones que el backend rechazaría; la autorización real la hace el
backend en cada petición. Ningún dato sensible se protege solo con `<Can>`: si no debe verse, el backend no debe enviarlo.

Viven en `@/shared/auth` y son la única comprobación de permisos de acciones del módulo:

```tsx
const canEdit = usePermission('roles:update');
const canSee = usePermission(['roles:read', 'permissions:read'], { mode: 'any' }); // por defecto 'all'

// Sin permiso: ausente (o `fallback`).
<Can permission="roles:create"><Button>Nuevo rol</Button></Can>
// Sin permiso: deshabilitado con motivo visible y accesible.
<Can permission="roles:delete" whenDenied="disable" reason="No tienes permiso para eliminar roles.">
  <Button>Eliminar</Button>
</Can>
```

- **Fuente**: la consulta `GET /permissions/effective` que indica `RbacApiProvider` (`effectivePermissionsQuery`), con el
  mismo adaptador y la misma puerta de build que el resto del módulo. Fuera de ese provider todo se deniega. Se lee de la
  caché, no de una copia en contexto: tras invalidarla, todos los componentes ven lo mismo en el mismo render.
- **Fail-closed**: cargando, con error (también si falla una recarga con datos previos), sin claves o con clave `null` →
  sin permiso.
- **Ámbito** (ADR-008): `platform-*` solo cuenta en plataforma y el resto solo fuera de ella, aunque la respuesta trajera
  otra cosa. `useRbacPermissionKeys()` da la clave del ámbito activo, o `null` si §11 no la define.
- **Sesión**: la identidad forma parte de la key de la consulta; al cambiarla se vuelve a «sin permiso» hasta la nueva
  respuesta.
- **Sin conexión**: si la petición de permisos queda en pausa se deniega solo si estaban invalidados o nunca se confirmaron;
  una recarga por foco en pausa conserva la pantalla. La tabla completa de estados está en la cabecera de
  `src/shared/auth/permissions.ts`. Si se deniega, `RolesPage` conserva el borrador del formulario de rol.
- **Pantallas**: `RolesPage` y `MembershipRolesPanel` usan `usePermissionsGate()`. «No tienes permiso» solo aparece con los
  permisos confirmados; pendientes → «Cargando permisos…»; fallo o respuesta mal formada → error con «Reintentar»,
  que muestra la carga mientras la petición está en vuelo y lleva el foco al título (o al contenedor del panel).
- `whenDenied="disable"` espera un control que aplique `disabled`; un enlace, suelto o dentro del control, se pinta sin
  destino, fuera del teclado. Ninguna pantalla la usa todavía: las ya aprobadas ocultan la acción.
- No cubren la regla 6 (escalamiento): `PermissionMatrix` y `missingPermissions` comparan las claves de un rol con las del
  actor; es una regla sobre los datos del rol, no sobre si se ofrece una acción.

## Acciones por fila (FE-05-007)

- Columna **Acciones** solo si el actor tiene `roles:update` (Editar) o `roles:delete` (Eliminar) en el ámbito
  (`rolesUpdatePermission(scope)`, `rolesDeletePermission(scope)`). §11 no define `platform-roles:update/delete`:
  en plataforma devuelven `null` y la tabla es de **solo lectura** (ambigüedad abierta del contrato).
- Roles `system`: sin botones; la celda indica «Protegido» con el motivo accesible (regla 4).
- Al cerrar un `ConfirmDialog` de este módulo el foco vuelve al botón que lo abrió (`returnFocus`); si la acción tuvo
  éxito, a la lista de roles (eliminar) o al título del panel (revocar).
- Eliminar pide confirmación (`ConfirmDialog`); sin actualización optimista. Éxito → `notify.success` e invalida
  `roleKeys.lists()`. Error (`RBAC_SYSTEM_ROLE_IMMUTABLE`, `RBAC_ROLE_IN_USE`, `RBAC_LAST_ADMIN`, `NOT_FOUND`, `FORBIDDEN`…)
  → toast global (`meta.errorToast`) + `ErrorState` persistente con folio; la fila y la caché no cambian.
  (Las mutaciones de crear/editar del formulario no usan toast de error: lo muestran en el campo o con folio.)
- Editar abre el formulario de FE-05-002 (ver abajo).

## Matriz de permisos (FE-05-003)

- Columna **Permisos** («Ver»/«Editar permisos») si el actor puede leer el catálogo (`permissionsReadPermission(scope)`).
  Abre `RolePermissionsPanel`: `GET /roles/{roleId}` + `GET /permissions` → `PermissionMatrix` (recursos como filas,
  acciones como columnas, una casilla etiquetada por permiso, «No aplica» si la acción no existe para el recurso).
- **Edición** solo en roles `custom` con `roles:update`. Roles `system` y ámbito plataforma: solo lectura (§11.4).
- **Sin escalamiento** (regla 6): los permisos que el actor no posee salen deshabilitados con motivo accesible; no se
  pueden otorgar ni quitar desde la UI. El backend sigue validando: `RBAC_PRIVILEGE_ESCALATION` → `ErrorState` con
  folio, sin cambiar la caché, y se refrescan los permisos efectivos.
- **`PUT` = reemplazo total**: se envía el conjunto completo. Lo que el rol ya tenía y el actor no posee se conserva en
  el envío para no revocarlo en silencio. Sin cambios, «Guardar» está deshabilitado y no
  hay petición. El mock interpreta «otorgar» como **añadir**: conservar una clave que el rol ya tenía no es escalamiento.
- **Claves fuera del catálogo** (FE-05-003-FIX, §11.4): el servidor valida el conjunto completo, así que
  `OutsideCatalogPermissions` las lista con «Quitar» (también las que el actor no posee: quitar no es escalamiento) y
  «Guardar» queda deshabilitado, con motivo, mientras quede alguna. Nunca se quitan en silencio. Ante
  `RBAC_UNKNOWN_PERMISSION` se refresca el catálogo y las claves enviadas que aparecen en `details[].key` quedan marcadas.
- **Foco**: al abrir va al título del panel; al guardar, cancelar o cerrar vuelve al botón de la fila, o al `h1` de la
  página si ese botón ya no existe.
- Solo se guardan en estado los cambios del usuario (no una copia del conjunto): si el detalle se refresca, se aplican
  sobre los permisos vigentes. El contrato no define concurrencia optimista: entre lectura y `PUT` gana el último.
- Éxito → invalida lista, detalle y permisos efectivos. El panel se descarta si cambia la identidad de sesión.

## Asignación de roles a membresías (FE-05-004)

- `MembershipRolesPanel` (`membershipId`, `membershipLabel`) es la pieza reutilizable: el futuro módulo de usuarios la monta
  dentro de `RbacApiProvider` con su propio id. Comprueba ella misma `role-assignments:read|create|delete`; sin el permiso,
  la acción no se muestra. §11 no define claves de plataforma para asignaciones: en ese ámbito, acceso restringido.
- **De dónde sale la membresía (provisional)**: el contrato no define cómo listarlas. `RolesPage` muestra
  `MembershipRolesSection` solo si `useMembershipOptions()` trae alguna, y solo las trae el mock (`MOCK_MEMBERSHIPS`, tras la
  puerta de build). Con el adaptador real, y por tanto en production, la sección **no aparece** hasta integrar 04-users.
- **Roles ofrecidos**: los del tenant activo aún no asignados; nunca de plataforma (tampoco si la respuesta los trajera, y
  `useAssignRole` los rechaza sin llamar al adaptador). La lista no trae `permissionKeys`, así que el escalamiento se
  comprueba con `GET /roles/{roleId}` del rol **elegido**: si incluye permisos que el actor no posee, «Asignar» queda
  deshabilitado con motivo.
- **Revocar** siempre pide confirmación. Asignar y revocar son idempotentes (un `200` en `POST` es éxito) y sin actualización
  optimista: éxito → invalida las asignaciones de la membresía y los permisos efectivos.
- **Errores** (`roleAssignmentErrorMessage`): texto propio para `RBAC_LAST_ADMIN`, `RBAC_PRIVILEGE_ESCALATION`,
  `RBAC_SCOPE_MISMATCH` y `NOT_FOUND`; `ErrorState` con folio, sin toast. El estado se descarta si cambia la sesión o la membresía.

## Auditoría de roles (FE-05-006)

- `/app/roles/auditoria` (`RolesAuditPage` → `AuditEventsTable`), solo en tenant: `audit:read` no existe en plataforma. Se
  llega con «Ver auditoría» en `RolesPage`, visible solo con ese permiso; no hay entrada en el menú (decisión de FE-05-008).
- **Dependiente de 12-audit**: `GET /audit-events?resourceType=role&limit&cursor` no existe todavía. La forma de `AuditEvent`
  y los nombres de acción (`auditActionLabel`) son provisionales; una acción desconocida se muestra en crudo. Si el Gateway
  responde `404` o `501`, también con filas ya cargadas → «Auditoría no disponible», sin filas ni «Reintentar».
- **Falla cerrada**: sin `audit:read` confirmado, o sin un tenant que coincida en la sesión y en el contexto efectivo, la tabla
  no se monta y no se pide la lista. Un `403` de la lista (por `status` o por `code`) borra de la caché las
  páginas ya cargadas y no se reintenta: ni un error posterior ni una cancelación las recuperan, solo una respuesta correcta.
- **Datos**: solo los 8 campos del tipo; REST y mock descartan cualquier otro antes de la caché (`toAuditEvent`). `actorId` y `resourceId`
  se muestran tal cual. `useAuditEvents` descarta los eventos de otro `tenantId` (defensa en profundidad) y los `id`
  repetidos entre páginas.
- **Paginación**: al cargar más, el foco va a la primera fila nueva (o al contenedor si no hay ninguna) y se anuncia cuántas
  son; el anuncio se borra al empezar una recarga o con un `403`. Al reintentar con filas cargadas se muestra la carga, y un segundo clic reutiliza la petición en curso.
- **Zona horaria (provisional)**: la sesión aún no trae `timeZone`. `useSessionTimeZone` usa la del navegador (UTC si no es un
  identificador IANA válido) y la vista indica cuál se aplica. Es el único punto que cambiar cuando la sesión la incluya.
- El mock trae eventos fijos (`MOCK_AUDIT_EVENTS`): crear o editar roles en el mock no añade eventos.

## Mock vs real

- **Por defecto `mock`**: `RbacApiProvider` crea `createMockRbacApi({ session })` con la sesión mock de
  FE-01-004. El mock emula al backend: `401` sin sesión, `403 FORBIDDEN` sin permiso, roles filtrados por
  ámbito (plataforma vs tenant) y por `tenantId`, cursor opaco, mutaciones en memoria por instancia
  (`422 RBAC_SYSTEM_ROLE_IMMUTABLE` en roles `system`, `409 RBAC_ROLE_IN_USE` con `MOCK_ROLE_ASSIGNMENTS`, `404` para
  otro tenant, `409 CONFLICT` por nombre duplicado, `400 VALIDATION_FAILED` en POST/PATCH, `422 RBAC_PRIVILEGE_ESCALATION` en POST
  con permisos no poseídos y en PUT de permisos al añadirlos, `422 RBAC_UNKNOWN_PERMISSION` en PUT con claves fuera del catálogo; en asignaciones, `409 RBAC_LAST_ADMIN`, `422 RBAC_SCOPE_MISMATCH`/`RBAC_PRIVILEGE_ESCALATION` y `404` para membresías de otro tenant; `POST` toma el tenant del contexto, nunca del cuerpo), `400 VALIDATION_FAILED` con `limit`/`cursor`
  inválidos, y errores forzados con `failures` (envelope §5 con `requestId`).
- **Cambiar a real**: en `api/data-source.ts` pon `RBAC_DATA_SOURCE = 'real'` (o `<RbacApiProvider source="real">`).
  Usa `createRestRbacApi(apiClient)` contra el Gateway. No hay variable `VITE_*` nueva a propósito.
- **Production (FE-05-001-FIX)**: `context/mock-availability.ts` expone `AVAILABLE_MOCK_RBAC_API`, que es
  `null` en un build con `VITE_APP_ENV=production` (reutiliza la puerta `AVAILABLE_MOCK_SESSIONS` de
  FE-01-FIX-01, evaluada en build). Rollup elimina entonces `createMockRbacApi` y los fixtures del bundle y
  `RbacApiProvider` usa siempre `createRestRbacApi`: nunca se muestran datos ficticios en production.
  El código de la app no debe importar `../mocks` salvo a través de esa puerta. Los fixtures de nivel superior
  deben ser expresiones sin efectos (un spread de arrays los mantendría en el bundle; ver `MOCK_ROLES`).
- **Pruebas**: `<RbacApiProvider api={createMockRbacApi({ session, roles: [], failures: { listRoles: {...} } })}>`.

## Permisos efectivos mock (provisional hasta ADR-004 / BE-05)

| Rol de sesión | Contexto | Permisos |
|---|---|---|
| `tenant_admin` | `tenant` | `roles:read`, `permissions:read`, `roles:update`, `roles:delete`, `roles:create`, `role-assignments:read`/`create`/`delete`, `audit:read`, `notifications:read`/`retry` |
| `superadmin` | `platform` | `platform-roles:read`, `platform-permissions:read` (solo roles/catálogo de plataforma) |
| `employee` | `self` | ninguno |

## Formulario de rol de tenant (FE-05-002)

- **Nuevo rol** (cabecera) solo con `roles:create`; **Editar** solo con `roles:update` y solo en roles `custom`
  (`rolesCreatePermission(scope)` / `rolesUpdatePermission(scope)`; `null` en plataforma → sin formulario).
- Campos con `FormField`: `name` obligatorio, 1–80 caracteres tras recortar (no vale solo espacios); `description`
  opcional, ≤ 500. Validación de cliente antes de enviar (foco en el primer campo con error); el backend vuelve a validar.
- `POST /roles` envía `{ name, description? }` (sin `permissionKeys`: los permisos son FE-05-003; nunca `tenantId`).
  `PATCH /roles/{roleId}` envía **solo los campos cambiados**; sin cambios no hay petición.
- Errores del servidor (`mapRoleServerError`): `VALIDATION_FAILED.details[]` → campo (`name`/`description`) con mensajes
  propios por `issue`; `CONFLICT` → «Ya existe un rol con ese nombre.» en `name`; el resto (`RBAC_SYSTEM_ROLE_IMMUTABLE`,
  `RBAC_PRIVILEGE_ESCALATION`, `FORBIDDEN`, `NOT_FOUND`, `5xx`) → `ErrorState` con folio. Sin toast global (`meta.errorToast: false`).
- Éxito → `notify.success` e invalidación de `roleKeys.lists()` (y del detalle al editar); el formulario se cierra.
- Aislamiento: el formulario abierto se descarta si cambia la identidad de sesión (usuario/ámbito/tenant); el mock
  asigna el tenant del contexto, no del cuerpo.
