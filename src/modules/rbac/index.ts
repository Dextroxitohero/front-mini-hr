export * from './api';
export { RbacApiProvider, type RbacApiProviderProps } from './context/RbacApiProvider';
export { useRbacApi } from './context/rbac-api-context';
export { useEffectivePermissions } from './hooks/useEffectivePermissions';
export { ROLES_PAGE_SIZE, useRolesList, type RolesListFilters } from './hooks/useRolesList';
export { ROLE_SCOPE_LABELS, ROLE_TYPE_LABELS } from './components/labels';
export { RoleTypeBadge } from './components/RoleTypeBadge';
export { RolesPage } from './pages/RolesPage';
export { RolesRoute } from './pages/RolesRoute';
export { RolesTable } from './pages/RolesTable';
// Los mocks viven en '@/modules/rbac/mocks' y no se re-exportan aquí.
