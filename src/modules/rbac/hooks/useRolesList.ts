import { useInfiniteQuery } from '@tanstack/react-query';
import { cursorQueryOptions, flattenPages } from '@/shared/api/query';
import { roleKeys } from '../api/query-keys';
import type { RoleListParams } from '../api/types';
import { useRbacApi } from '../context/rbac-api-context';

export type RolesListFilters = Pick<RoleListParams, 'sort' | 'type'>;

export const ROLES_PAGE_SIZE = 20;

/** Lista paginada de roles (`GET /roles`, §6). `enabled` evita pedirla sin `roles:read`. */
export function useRolesList(filters: RolesListFilters = { sort: 'name' }, { enabled = true }: { enabled?: boolean } = {}) {
  const api = useRbacApi();
  const query = useInfiniteQuery({
    ...cursorQueryOptions({
      queryKey: roleKeys.list(filters),
      limit: ROLES_PAGE_SIZE,
      fetchPage: (pagination, { signal }) => api.listRoles({ ...filters, ...pagination }, { signal }),
    }),
    enabled,
  });
  return { ...query, roles: flattenPages(query.data) };
}
