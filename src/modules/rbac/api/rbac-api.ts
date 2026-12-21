import { apiClient, type ApiClient, type PaginatedResponse } from '@/shared/api';
import type { AuthorizationContext, PermissionCatalog, Role, RoleListParams, RoleSortField } from './types';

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
  };
}
