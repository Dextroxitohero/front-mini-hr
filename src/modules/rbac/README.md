# `src/modules/rbac` — 05-rbac (frontend)

Roles de sistema y personalizables (FE-05-001), acciones Editar/Eliminar por fila (FE-05-007) y formulario de creación/edición de rol de tenant (FE-05-002). Contrato: `contracts/API.md` §11 (**`propuesto`**).
Toda la autorización de la UI es **solo UX**: el backend valida cada petición (spec regla 1).

## Estructura

| Ruta | Contenido |
|---|---|
| `api/types.ts` | Tipos §11.1 (`Role`, `Permission`, `AuthorizationContext`, …) y códigos `RBAC_*` (§11.3). |
| `api/rbac-api.ts` | Interfaz `RbacApi` + `createRestRbacApi(client)` (real, cliente REST de `@/shared/api`): `GET`/`POST /roles`, `PATCH`/`DELETE /roles/{roleId}`, permisos. |
| `api/data-source.ts` | `RBAC_DATA_SOURCE` (`'mock'` por defecto) y latencia del mock. |
| `mocks/` | `createMockRbacApi` (backend en memoria) y fixtures tipados, incluidos envelopes de error. |
| `context/` | `RbacApiProvider` / `useRbacApi`: inyección del adaptador; `mock-availability.ts`: puerta de build del mock. |
| `hooks/` | `useEffectivePermissions` (`GET /permissions/effective`), `useRolesList` (`GET /roles`, cursor §6), `useCreateRole`, `useUpdateRole`/`useDeleteRole` (mutaciones; editar/eliminar rechazan roles `system` sin llamar al adaptador). |
| `pages/` | `RolesPage` (estados), `RolesTable` (`DataTable` + columna Acciones + `ConfirmDialog`), `RolesRoute` (entrada de ruta). |
| `components/RoleForm.tsx`, `components/role-form-validation.ts` | Formulario crear/editar (FE-05-002) con `FormField`; validación de cliente y mapeo de errores del servidor a campos. |

Rutas: `/app/roles` (tenant, `tenant_admin`) y `/admin/roles` (plataforma, `superadmin`), detrás de
`RequireAccess`. Dentro, la tabla exige el permiso de lectura de roles **del ámbito del contexto**
(§11.2, ADR-008: claves únicas por ámbito): `roles:read` en tenant y `platform-roles:read` en plataforma
(`rolesReadPermission(scope)`).

## Acciones por fila (FE-05-007)

- Columna **Acciones** solo si el actor tiene `roles:update` (Editar) o `roles:delete` (Eliminar) en el ámbito
  (`rolesUpdatePermission(scope)`, `rolesDeletePermission(scope)`). §11 no define `platform-roles:update/delete`:
  en plataforma devuelven `null` y la tabla es de **solo lectura** (ambigüedad abierta del contrato).
- Roles `system`: sin botones; la celda indica «Protegido» con el motivo accesible (regla 4).
- Eliminar pide confirmación (`ConfirmDialog`); sin actualización optimista. Éxito → `notify.success` e invalida
  `roleKeys.lists()`. Error (`RBAC_SYSTEM_ROLE_IMMUTABLE`, `RBAC_ROLE_IN_USE`, `RBAC_LAST_ADMIN`, `NOT_FOUND`, `FORBIDDEN`…)
  → toast global (`meta.errorToast`) + `ErrorState` persistente con folio; la fila y la caché no cambian.
  (Las mutaciones de crear/editar del formulario no usan toast de error: lo muestran en el campo o con folio.)
- Editar abre el formulario de FE-05-002 (ver abajo).

## Mock vs real

- **Por defecto `mock`**: `RbacApiProvider` crea `createMockRbacApi({ session })` con la sesión mock de
  FE-01-004. El mock emula al backend: `401` sin sesión, `403 FORBIDDEN` sin permiso, roles filtrados por
  ámbito (plataforma vs tenant) y por `tenantId`, cursor opaco, mutaciones en memoria por instancia
  (`422 RBAC_SYSTEM_ROLE_IMMUTABLE` en roles `system`, `409 RBAC_ROLE_IN_USE` con `MOCK_ROLE_ASSIGNMENTS`, `404` para
  otro tenant, `409 CONFLICT` por nombre duplicado, `400 VALIDATION_FAILED` en POST/PATCH, `422 RBAC_PRIVILEGE_ESCALATION` en POST
  con permisos no poseídos; `POST` toma el tenant del contexto, nunca del cuerpo), `400 VALIDATION_FAILED` con `limit`/`cursor`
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
| `tenant_admin` | `tenant` | `roles:read`, `permissions:read`, `roles:update`, `roles:delete`, `roles:create` |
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
