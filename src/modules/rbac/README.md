# `src/modules/rbac` — 05-rbac (frontend)

Roles de sistema y personalizables (FE-05-001). Contrato: `contracts/API.md` §11 (**`propuesto`**).
Toda la autorización de la UI es **solo UX**: el backend valida cada petición (spec regla 1).

## Estructura

| Ruta | Contenido |
|---|---|
| `api/types.ts` | Tipos §11.1 (`Role`, `Permission`, `AuthorizationContext`, …) y códigos `RBAC_*` (§11.3). |
| `api/rbac-api.ts` | Interfaz `RbacApi` + `createRestRbacApi(client)` (real, cliente REST de `@/shared/api`). |
| `api/data-source.ts` | `RBAC_DATA_SOURCE` (`'mock'` por defecto) y latencia del mock. |
| `mocks/` | `createMockRbacApi` (backend en memoria) y fixtures tipados, incluidos envelopes de error. |
| `context/` | `RbacApiProvider` / `useRbacApi`: inyección del adaptador. |
| `hooks/` | `useEffectivePermissions` (`GET /permissions/effective`), `useRolesList` (`GET /roles`, cursor §6). |
| `pages/` | `RolesPage` (estados), `RolesTable` (`DataTable`), `RolesRoute` (entrada de ruta). |

Rutas: `/app/roles` (tenant, `tenant_admin`) y `/admin/roles` (plataforma, `superadmin`), detrás de
`RequireAccess`. Dentro, la tabla exige `roles:read` en el contexto efectivo.

## Mock vs real

- **Por defecto `mock`**: `RbacApiProvider` crea `createMockRbacApi({ session })` con la sesión mock de
  FE-01-004. El mock emula al backend: `401` sin sesión, `403 FORBIDDEN` sin permiso, roles filtrados por
  ámbito (plataforma vs tenant) y por `tenantId`, cursor opaco, `400 VALIDATION_FAILED` con `limit`/`cursor`
  inválidos, y errores forzados con `failures` (envelope §5 con `requestId`).
- **Cambiar a real**: en `api/data-source.ts` pon `RBAC_DATA_SOURCE = 'real'` (o `<RbacApiProvider source="real">`).
  Usa `createRestRbacApi(apiClient)` contra el Gateway. No hay variable `VITE_*` nueva a propósito.
- **Pruebas**: `<RbacApiProvider api={createMockRbacApi({ session, roles: [], failures: { listRoles: {...} } })}>`.

## Permisos efectivos mock (provisional hasta ADR-004 / BE-05)

| Rol de sesión | Contexto | Permisos |
|---|---|---|
| `tenant_admin` | `tenant` | `roles:read`, `permissions:read` |
| `superadmin` | `platform` | `roles:read`, `permissions:read` (solo roles/catálogo de plataforma) |
| `employee` | `self` | ninguno |
