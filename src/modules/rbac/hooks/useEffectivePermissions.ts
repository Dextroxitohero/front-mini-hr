import { useQuery } from '@tanstack/react-query';
import { effectivePermissionsKey } from '../api/query-keys';
import type { PermissionKey } from '../api/types';
import { useRbacApi } from '../context/rbac-api-context';

/**
 * Contexto de autorización efectivo (`GET /permissions/effective`). **Solo UX**: decide qué mostrar,
 * pero cada petición la vuelve a autorizar el backend (spec regla 1).
 */
export function useEffectivePermissions() {
  const api = useRbacApi();
  const query = useQuery({
    queryKey: effectivePermissionsKey,
    queryFn: ({ signal }) => api.getEffectivePermissions({ signal }),
  });
  const can = (permission: PermissionKey) => query.data?.permissions.includes(permission) ?? false;
  return { ...query, can };
}
