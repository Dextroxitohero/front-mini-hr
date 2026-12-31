export * from './api';
export { RbacApiProvider, type RbacApiProviderProps } from './context/RbacApiProvider';
export { useRbacApi } from './context/rbac-api-context';
export { useMembershipOptions, type MembershipOption } from './context/membership-options-context';
export { useEffectivePermissions } from './hooks/useEffectivePermissions';
export { usePermissionsGate, type PermissionsGate } from './hooks/usePermissionsGate';
export { PermissionsErrorState, type PermissionsErrorStateProps } from './components/PermissionsErrorState';
export { useRbacPermissionKeys } from './hooks/useRbacPermissionKeys';
export { useSessionIdentity } from './hooks/useSessionIdentity';
export { useSessionTimeZone } from './hooks/useSessionTimeZone';
export { NativeSelect, type NativeSelectProps } from './components/NativeSelect';
export { AUDIT_PAGE_SIZE, useAuditEvents } from './hooks/useAuditEvents';
export { ROLES_PAGE_SIZE, useRolesList, type RolesListFilters } from './hooks/useRolesList';
export {
  SYSTEM_ROLE_IMMUTABLE_MESSAGE,
  isRoleMutable,
  useCreateRole,
  useDeleteRole,
  useSetRolePermissions,
  useUpdateRole,
  type SetRolePermissionsVariables,
  type UpdateRoleVariables,
} from './hooks/useRoleMutations';
export { usePermissionCatalog } from './hooks/usePermissionCatalog';
export { useRolePermissions, type RoleWithPermissions } from './hooks/useRolePermissions';
export { useAssignRole, useRevokeRole, useRoleAssignments, type AssignRoleVariables } from './hooks/useRoleAssignments';
export { MembershipRolesPanel, type MembershipRolesPanelProps } from './components/MembershipRolesPanel';
export { MembershipRolesSection, type MembershipRolesSectionProps } from './components/MembershipRolesSection';
export { listAssignableRoles, missingPermissions, roleAssignmentErrorMessage } from './components/role-assignment-model';
export { ROLE_SCOPE_LABELS, ROLE_TYPE_LABELS, auditActionLabel, auditResourceTypeLabel } from './components/labels';
export { RoleTypeBadge } from './components/RoleTypeBadge';
export { RoleForm, type RoleFormProps } from './components/RoleForm';
export { PermissionMatrix, type PermissionMatrixProps } from './components/PermissionMatrix';
export { RolePermissionsPanel, type RolePermissionsPanelProps } from './components/RolePermissionsPanel';
export {
  applyPermissionChanges,
  buildPermissionMatrix,
  hasSamePermissions,
  type PermissionMatrixModel,
  type PermissionMatrixRow,
} from './components/permission-matrix-model';
export {
  ROLE_FORM_MESSAGES,
  mapRoleServerError,
  validateRoleForm,
  type RoleFormErrors,
  type RoleFormField,
  type RoleFormValues,
  type RoleServerErrorMapping,
} from './components/role-form-validation';
export { RolesAuditPage } from './pages/RolesAuditPage';
export { AuditEventsTable, type AuditEventsTableProps } from './pages/AuditEventsTable';
export { RolesPage } from './pages/RolesPage';
export { RolesTable, type RolesTableProps } from './pages/RolesTable';
// Los mocks viven en '@/modules/rbac/mocks' y no se re-exportan aquí.
