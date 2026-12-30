import { apiClient, type ApiClient, type PaginatedResponse } from '@/shared/api';
import type {
  AuditEvent,
  AuditEventListParams,
  AuthorizationContext,
  PermissionCatalog,
  Role,
  RoleAssignment,
  RoleAssignmentInput,
  RoleAssignmentList,
  RoleCreateInput,
  RoleListParams,
  RolePermissionsInput,
  RoleSortField,
  RoleUpdateInput,
} from './types';

export interface RbacRequestOptions {
  signal?: AbortSignal;
}

/**
 * Adaptador de datos de 05-rbac. Dos implementaciones con la misma forma:
 * - `createRestRbacApi` (real): cliente REST del Gateway contra §11.
 * - `createMockRbacApi` (`../mocks`): datos tipados en memoria, mientras BE-05 no exista.
 * La selección está en `data-source.ts`. Ambas lanzan `ApiError` con el envelope §5.
 */
export interface RbacApi {
  /** `GET /api/v1/permissions/effective` (requiere sesión). */
  getEffectivePermissions(options?: RbacRequestOptions): Promise<AuthorizationContext>;
  /** `GET /api/v1/permissions` (`permissions:read`), catálogo sin paginar. */
  listPermissions(options?: RbacRequestOptions): Promise<PermissionCatalog>;
  /** `GET /api/v1/roles` (`roles:read`), paginado por cursor (§6), sin `permissionKeys`. */
  listRoles(params?: RoleListParams, options?: RbacRequestOptions): Promise<PaginatedResponse<Role>>;
  /**
   * `GET /api/v1/roles/{roleId}` (permiso de lectura de roles del ámbito) → `Role` con `permissionKeys`.
   * `NOT_FOUND` incluye roles de otro tenant.
   */
  getRole(roleId: string, options?: RbacRequestOptions): Promise<Role>;
  /**
   * `POST /api/v1/roles` (`roles:create`) → `201 Role`. Errores: `VALIDATION_FAILED` (`details` por campo),
   * `CONFLICT` (nombre duplicado en el tenant), `RBAC_PRIVILEGE_ESCALATION`. El tenant lo decide el backend
   * por el contexto de la sesión: el cuerpo nunca lleva `tenantId`.
   */
  createRole(input: RoleCreateInput, options?: RbacRequestOptions): Promise<Role>;
  /**
   * `PATCH /api/v1/roles/{roleId}` (`roles:update`) → `200 Role`. Errores: `RBAC_SYSTEM_ROLE_IMMUTABLE`
   * (422), `CONFLICT`, `VALIDATION_FAILED`, `NOT_FOUND` (incluye roles de otro tenant).
   */
  updateRole(roleId: string, input: RoleUpdateInput, options?: RbacRequestOptions): Promise<Role>;
  /**
   * `PUT /api/v1/roles/{roleId}/permissions` (`roles:update`) → `200 Role`. Reemplazo total e idempotente: se
   * envía el conjunto completo. Errores: `RBAC_SYSTEM_ROLE_IMMUTABLE`, `RBAC_PRIVILEGE_ESCALATION`,
   * `RBAC_UNKNOWN_PERMISSION` (422); `VALIDATION_FAILED` (400); `FORBIDDEN` siempre en plataforma (§11.4).
   */
  setRolePermissions(roleId: string, input: RolePermissionsInput, options?: RbacRequestOptions): Promise<Role>;
  /**
   * `DELETE /api/v1/roles/{roleId}` (`roles:delete`) → `204`. Errores: `RBAC_SYSTEM_ROLE_IMMUTABLE` (422),
   * `RBAC_ROLE_IN_USE` (409), `RBAC_LAST_ADMIN` (409), `NOT_FOUND` (incluye roles de otro tenant).
   */
  deleteRole(roleId: string, options?: RbacRequestOptions): Promise<void>;
  /** `GET /api/v1/role-assignments?membershipId=` (`role-assignments:read`). `NOT_FOUND` incluye otro tenant. */
  listRoleAssignments(membershipId: string, options?: RbacRequestOptions): Promise<RoleAssignmentList>;
  /**
   * `POST /api/v1/role-assignments` (`role-assignments:create`) → `201`, o `200` si ya existía (idempotente: no es
   * un error). Errores: `RBAC_PRIVILEGE_ESCALATION`, `RBAC_SCOPE_MISMATCH` (422), `NOT_FOUND`.
   */
  createRoleAssignment(input: RoleAssignmentInput, options?: RbacRequestOptions): Promise<RoleAssignment>;
  /**
   * `DELETE /api/v1/role-assignments/{membershipId}/{roleId}` (`role-assignments:delete`) → `204` (idempotente).
   * Errores: `RBAC_LAST_ADMIN` (409), `NOT_FOUND`.
   */
  deleteRoleAssignment(input: RoleAssignmentInput, options?: RbacRequestOptions): Promise<void>;
  /**
   * `GET /api/v1/audit-events?resourceType=&limit&cursor` (`audit:read`, solo tenant), paginado por cursor (§6).
   * **Dependiente de 12-audit**: mientras no exista, el Gateway puede responder `404` o `501`.
   */
  listAuditEvents(params: AuditEventListParams, options?: RbacRequestOptions): Promise<PaginatedResponse<AuditEvent>>;
}

/** Solo los campos del tipo: si el backend (o el mock) trajera otros, no llegan a la caché ni a la UI. */
export function toAuditEvent(event: AuditEvent): AuditEvent {
  const { id, occurredAt, actorId, action, resourceType, resourceId, tenantId, requestId } = event;
  return { id, occurredAt, actorId, action, resourceType, resourceId, tenantId, requestId };
}

/** El id es opaco: se codifica para que nunca altere la ruta. */
function rolePath(roleId: string): string {
  return `/roles/${encodeURIComponent(roleId)}`;
}

export function createRestRbacApi(client: ApiClient = apiClient): RbacApi {
  return {
    async getEffectivePermissions({ signal } = {}) {
      return (await client.get<AuthorizationContext>('/permissions/effective', { signal })).data;
    },
    async listPermissions({ signal } = {}) {
      return (await client.get<PermissionCatalog>('/permissions', { signal })).data;
    },
    async listRoles({ type, ...pagination } = {}, { signal } = {}) {
      const response = await client.getPage<Role, RoleSortField>('/roles', pagination, {
        signal,
        query: { type },
      });
      return response.data;
    },
    async getRole(roleId, { signal } = {}) {
      return (await client.get<Role>(rolePath(roleId), { signal })).data;
    },
    async createRole(input, { signal } = {}) {
      return (await client.post<Role>('/roles', input, { signal })).data;
    },
    async updateRole(roleId, input, { signal } = {}) {
      return (await client.patch<Role>(rolePath(roleId), input, { signal })).data;
    },
    async setRolePermissions(roleId, input, { signal } = {}) {
      return (await client.put<Role>(`${rolePath(roleId)}/permissions`, input, { signal })).data;
    },
    async deleteRole(roleId, { signal } = {}) {
      await client.delete(rolePath(roleId), { signal });
    },
    async listRoleAssignments(membershipId, { signal } = {}) {
      return (await client.get<RoleAssignmentList>('/role-assignments', { signal, query: { membershipId } })).data;
    },
    async createRoleAssignment({ membershipId, roleId }, { signal } = {}) {
      return (await client.post<RoleAssignment>('/role-assignments', { membershipId, roleId }, { signal })).data;
    },
    async deleteRoleAssignment({ membershipId, roleId }, { signal } = {}) {
      await client.delete(`/role-assignments/${encodeURIComponent(membershipId)}/${encodeURIComponent(roleId)}`, { signal });
    },
    async listAuditEvents({ resourceType, limit, cursor }, { signal } = {}) {
      const { data } = await client.getPage<AuditEvent>('/audit-events', { limit, cursor }, { signal, query: { resourceType } });
      return { items: data.items.map(toAuditEvent), page: data.page };
    },
  };
}
