import { useQuery } from '@tanstack/react-query';
import { roleKeys } from '../api/query-keys';
import type { PermissionKey, Role } from '../api/types';
import { useRbacApi } from '../context/rbac-api-context';

export type RoleWithPermissions = Role & { permissionKeys: PermissionKey[] };

/**
 * Detalle de un rol con sus permisos (`GET /roles/{roleId}`). No se reutiliza de caché entre aperturas
 * (`gcTime`/`staleTime` 0): el `PUT` es reemplazo total y partir de un conjunto viejo desharía cambios ajenos.
 */
export function useRolePermissions(roleId: string, { enabled = true }: { enabled?: boolean } = {}) {
  const api = useRbacApi();
  return useQuery({
    queryKey: roleKeys.detail(roleId),
    queryFn: async ({ signal }): Promise<RoleWithPermissions> => {
      const role = await api.getRole(roleId, { signal });
      if (!Array.isArray(role.permissionKeys)) {
        // Tratarlo como "sin permisos" haría que guardar los borrase: se muestra como error (mensaje genérico).
        throw new Error('GET /roles/{roleId} sin permissionKeys (contrato §11.1).');
      }
      return { ...role, permissionKeys: role.permissionKeys };
    },
    enabled,
    staleTime: 0,
    gcTime: 0,
  });
}
