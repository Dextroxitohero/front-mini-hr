import { usePermissionScope } from '@/shared/auth';
import {
  auditReadPermission,
  permissionsReadPermission,
  roleAssignmentsCreatePermission,
  roleAssignmentsDeletePermission,
  roleAssignmentsReadPermission,
  rolesCreatePermission,
  rolesDeletePermission,
  rolesReadPermission,
  rolesUpdatePermission,
  type AuthorizationScope,
  type PermissionKey,
} from '../api/types';

/**
 * Claves del módulo en el ámbito activo, para `usePermission` y `<Can>`. `null` si §11 no define la clave en ese ámbito
 * o si el ámbito aún no se conoce; `null` nunca se concede.
 */
export function useRbacPermissionKeys() {
  const scope = usePermissionScope();
  const keyFor = (permission: (scope: AuthorizationScope) => PermissionKey | null) => (scope === null ? null : permission(scope));
  return {
    rolesRead: keyFor(rolesReadPermission),
    rolesCreate: keyFor(rolesCreatePermission),
    rolesUpdate: keyFor(rolesUpdatePermission),
    rolesDelete: keyFor(rolesDeletePermission),
    permissionsRead: keyFor(permissionsReadPermission),
    roleAssignmentsRead: keyFor(roleAssignmentsReadPermission),
    roleAssignmentsCreate: keyFor(roleAssignmentsCreatePermission),
    roleAssignmentsDelete: keyFor(roleAssignmentsDeletePermission),
    auditRead: keyFor(auditReadPermission),
  };
}
