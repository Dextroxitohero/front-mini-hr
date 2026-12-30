import { apiClient, type ApiClient, type PaginatedResponse } from '@/shared/api';
import type {
  AuthorizationContext,
  PermissionCatalog,
  Role,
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
  };
}
