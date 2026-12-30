import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, generateRequestId } from '@/shared/api';
import { toApiError } from '@/shared/api/query';
import { effectivePermissionsKey, permissionKeys as permissionCatalogKeys, roleKeys } from '../api/query-keys';
import type { PermissionKey, Role, RoleCreateInput, RoleUpdateInput } from '../api/types';
import { useRbacApi } from '../context/rbac-api-context';

export const SYSTEM_ROLE_IMMUTABLE_MESSAGE = 'Los roles de sistema no se pueden editar ni eliminar.';

/** `true` si la UI puede ofrecer editar/eliminar el rol (regla 4: los `system` son inmutables). */
export function isRoleMutable(role: Pick<Role, 'type'>): boolean {
  return role.type !== 'system';
}

/**
 * Defensa en profundidad del cliente (FE-05-007): una mutación sobre un rol `system` se rechaza
 * **sin llamar al adaptador**, con el mismo código que respondería el backend (§11.3). El backend
 * sigue siendo la autoridad: si aun así responde `RBAC_SYSTEM_ROLE_IMMUTABLE` se muestra el error.
 */
function assertMutable(role: Role): void {
  if (!isRoleMutable(role)) {
    const requestId = generateRequestId();
    throw new ApiError({
      status: 0,
      code: 'RBAC_SYSTEM_ROLE_IMMUTABLE',
      message: SYSTEM_ROLE_IMMUTABLE_MESSAGE,
      requestId,
      requestIdSource: 'client',
      clientRequestId: requestId,
      isClientError: true,
    });
  }
}

export interface UpdateRoleVariables {
  role: Role;
  input: RoleUpdateInput;
}

/**
 * `POST /roles` (`roles:create`), usado por el formulario de FE-05-002. Sin toast global de error: el
 * formulario muestra `details` campo a campo y el resto como error con folio. Éxito → invalida la lista.
 */
export function useCreateRole() {
  const api = useRbacApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [...roleKeys.all, 'create'],
    mutationFn: (input: RoleCreateInput) => api.createRole(input),
    meta: { errorToast: false },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: roleKeys.lists() });
    },
  });
}

/**
 * `PATCH /roles/{roleId}` (`roles:update`), usado por el formulario de FE-05-002. Sin actualización
 * optimista: si el servidor rechaza (`RBAC_SYSTEM_ROLE_IMMUTABLE`, `CONFLICT`, `VALIDATION_FAILED`, …) la
 * caché no cambia. Sin toast global: el formulario muestra el error en el campo o con folio.
 */
export function useUpdateRole() {
  const api = useRbacApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [...roleKeys.all, 'update'],
    mutationFn: async ({ role, input }: UpdateRoleVariables) => {
      assertMutable(role);
      return api.updateRole(role.id, input);
    },
    meta: { errorToast: false },
    onSuccess: async (_updated, { role }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roleKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: roleKeys.detail(role.id) }),
      ]);
    },
  });
}

export interface SetRolePermissionsVariables {
  role: Role;
  /** Conjunto **completo** resultante: el `PUT` es reemplazo total. */
  permissionKeys: PermissionKey[];
}

/**
 * `PUT /roles/{roleId}/permissions` (`roles:update`), usado por la matriz de FE-05-003. Sin actualización
 * optimista ni toast global (la matriz muestra el error con folio). Éxito → invalida lista, detalle y permisos
 * efectivos (el actor puede tener ese rol). `RBAC_PRIVILEGE_ESCALATION` → refresca los permisos efectivos:
 * los que mostraba la UI estaban desactualizados. `RBAC_UNKNOWN_PERMISSION` → refresca el catálogo, por lo mismo.
 */
export function useSetRolePermissions() {
  const api = useRbacApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [...roleKeys.all, 'set-permissions'],
    mutationFn: async ({ role, permissionKeys }: SetRolePermissionsVariables) => {
      assertMutable(role);
      return api.setRolePermissions(role.id, { permissionKeys });
    },
    meta: { errorToast: false },
    onSuccess: async (_updated, { role }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roleKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: roleKeys.detail(role.id) }),
        queryClient.invalidateQueries({ queryKey: effectivePermissionsKey }),
      ]);
    },
    onError: (error) => {
      const { code } = toApiError(error);
      if (code === 'RBAC_PRIVILEGE_ESCALATION') {
        void queryClient.invalidateQueries({ queryKey: effectivePermissionsKey });
      } else if (code === 'RBAC_UNKNOWN_PERMISSION') {
        void queryClient.invalidateQueries({ queryKey: permissionCatalogKeys.lists() });
      }
    },
  });
}

/**
 * `DELETE /roles/{roleId}` (`roles:delete`). Sin actualización optimista: la fila solo desaparece
 * cuando el servidor confirma (`204`) y se invalida la lista; un error deja la caché intacta.
 */
export function useDeleteRole() {
  const api = useRbacApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [...roleKeys.all, 'delete'],
    mutationFn: async (role: Role) => {
      assertMutable(role);
      await api.deleteRole(role.id);
    },
    meta: { errorToast: 'No se pudo eliminar el rol' },
    onSuccess: async (_result, role) => {
      queryClient.removeQueries({ queryKey: roleKeys.detail(role.id) });
      await queryClient.invalidateQueries({ queryKey: roleKeys.lists() });
    },
  });
}
