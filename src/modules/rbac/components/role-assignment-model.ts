import type { ApiError } from '@/shared/api';
import type { AuthorizationContext, PermissionKey, Role, RoleAssignment } from '../api/types';

/** Textos propios por código: la UI no depende del `message` del servidor para estos casos. */
export const ROLE_ASSIGNMENT_ERROR_MESSAGES = {
  RBAC_LAST_ADMIN: 'Es el último administrador activo del tenant. Asigna antes el rol a otra persona.',
  RBAC_PRIVILEGE_ESCALATION: 'No puedes asignar un rol con permisos que no posees.',
  RBAC_SCOPE_MISMATCH: 'El rol no corresponde al ámbito de la membresía.',
  NOT_FOUND: 'La membresía o el rol ya no existe.',
} as const;

/** Mensaje seguro de un error al asignar o revocar; los demás códigos usan el del envelope (§5, ya seguro). */
export function roleAssignmentErrorMessage(error: ApiError): string {
  return Object.hasOwn(ROLE_ASSIGNMENT_ERROR_MESSAGES, error.code)
    ? ROLE_ASSIGNMENT_ERROR_MESSAGES[error.code as keyof typeof ROLE_ASSIGNMENT_ERROR_MESSAGES]
    : error.message;
}

/**
 * Roles que se pueden ofrecer: los del tenant activo que la membresía aún no tiene. Los de plataforma no se ofrecen
 * nunca y en contexto de plataforma no se ofrece ninguno (regla 2), aunque la respuesta los trajera.
 */
export function listAssignableRoles(
  roles: readonly Role[],
  assignments: readonly RoleAssignment[],
  context: Pick<AuthorizationContext, 'scope' | 'tenantId'>,
): Role[] {
  if (context.scope === 'platform') {
    return [];
  }
  const assigned = new Set(assignments.map((assignment) => assignment.roleId));
  return roles.filter((role) => role.scope === 'tenant' && role.tenantId === context.tenantId && !assigned.has(role.id));
}

/** Permisos del rol que el actor no posee: si hay alguno, asignarlo sería escalamiento (regla 6). */
export function missingPermissions(
  rolePermissions: readonly PermissionKey[],
  actorPermissions: readonly PermissionKey[],
): PermissionKey[] {
  return rolePermissions.filter((key) => !actorPermissions.includes(key));
}
