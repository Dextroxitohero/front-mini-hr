export * from './api';
export { RbacApiProvider, type RbacApiProviderProps } from './context/RbacApiProvider';
export { useRbacApi } from './context/rbac-api-context';
export { useEffectivePermissions } from './hooks/useEffectivePermissions';
export { ROLES_PAGE_SIZE, useRolesList, type RolesListFilters } from './hooks/useRolesList';
export {
  SYSTEM_ROLE_IMMUTABLE_MESSAGE,
  isRoleMutable,
  useCreateRole,
  useDeleteRole,
  useUpdateRole,
  type UpdateRoleVariables,
} from './hooks/useRoleMutations';
export { ROLE_SCOPE_LABELS, ROLE_TYPE_LABELS } from './components/labels';
export { RoleTypeBadge } from './components/RoleTypeBadge';
export { RoleForm, type RoleFormProps } from './components/RoleForm';
export {
  ROLE_FORM_MESSAGES,
  mapRoleServerError,
  validateRoleForm,
  type RoleFormErrors,
  type RoleFormField,
  type RoleFormValues,
  type RoleServerErrorMapping,
} from './components/role-form-validation';
export { RolesPage } from './pages/RolesPage';
export { RolesRoute } from './pages/RolesRoute';
export { RolesTable, type RolesTableProps } from './pages/RolesTable';
// Los mocks viven en '@/modules/rbac/mocks' y no se re-exportan aquí.
