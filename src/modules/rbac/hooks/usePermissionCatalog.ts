import { useQuery } from '@tanstack/react-query';
import { permissionKeys } from '../api/query-keys';
import { useRbacApi } from '../context/rbac-api-context';

/** Catálogo de permisos asignables en el ámbito activo (`GET /permissions`, sin paginar). */
export function usePermissionCatalog() {
  const api = useRbacApi();
  return useQuery({
    queryKey: permissionKeys.list({}),
    queryFn: ({ signal }) => api.listPermissions({ signal }),
  });
}
