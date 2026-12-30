import { createQueryKeys } from '@/shared/api/query';

/** Keys de TanStack Query del módulo. El QueryClient ya es uno por identidad (FE-01-005). */
export const roleKeys = createQueryKeys('rbac-roles');
export const roleAssignmentKeys = createQueryKeys('rbac-role-assignments');
export const auditEventKeys = createQueryKeys('rbac-audit-events');
export const permissionKeys = createQueryKeys('rbac-permissions');
export const effectivePermissionsKey = ['rbac-permissions', 'effective'] as const;
