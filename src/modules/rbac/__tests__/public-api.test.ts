import * as rbac from '..';
import * as rbacApi from '../api';
import * as mocks from '../mocks';

describe('API pública de @/modules/rbac', () => {
  it('expone adaptadores, hooks, componentes, keys y constantes', () => {
    expect(rbac.RBAC_DATA_SOURCE).toBe('mock');
    expect(rbac.RBAC_MOCK_LATENCY_MS).toBeGreaterThan(0);
    expect(rbac.RBAC_PERMISSIONS).toEqual({
      rolesRead: 'roles:read',
      permissionsRead: 'permissions:read',
      platformRolesRead: 'platform-roles:read',
      platformPermissionsRead: 'platform-permissions:read',
      rolesCreate: 'roles:create',
      rolesUpdate: 'roles:update',
      rolesDelete: 'roles:delete',
      roleAssignmentsRead: 'role-assignments:read',
      roleAssignmentsCreate: 'role-assignments:create',
      roleAssignmentsDelete: 'role-assignments:delete',
      auditRead: 'audit:read',
    });
    expect(rbac.rolesReadPermission('tenant')).toBe('roles:read');
    expect(rbac.rolesReadPermission('self')).toBe('roles:read');
    expect(rbac.rolesReadPermission('platform')).toBe('platform-roles:read');
    expect(rbac.permissionsReadPermission('tenant')).toBe('permissions:read');
    expect(rbac.permissionsReadPermission('platform')).toBe('platform-permissions:read');
    expect(rbac.rolesUpdatePermission('tenant')).toBe('roles:update');
    expect(rbac.rolesDeletePermission('tenant')).toBe('roles:delete');
    // §11 no define claves de plataforma para editar/eliminar roles: solo lectura en plataforma.
    expect(rbac.rolesUpdatePermission('platform')).toBeNull();
    expect(rbac.rolesDeletePermission('platform')).toBeNull();
    expect(rbac.rolesCreatePermission('tenant')).toBe('roles:create');
    expect(rbac.rolesCreatePermission('platform')).toBeNull();
    for (const permission of [rbac.roleAssignmentsReadPermission, rbac.roleAssignmentsCreatePermission, rbac.roleAssignmentsDeletePermission]) {
      expect(permission('tenant')).toMatch(/^role-assignments:/);
      expect(permission('platform')).toBeNull();
    }
    // `audit:read` solo existe en tenant.
    expect(rbac.auditReadPermission('tenant')).toBe('audit:read');
    expect(rbac.auditReadPermission('platform')).toBeNull();
    expect(rbac.auditReadPermission('self')).toBeNull();
    expect(rbac.auditEventKeys.all).toEqual(['rbac-audit-events']);
    expect(rbac.AUDIT_PAGE_SIZE).toBe(20);
    expect(rbac.ROLE_NAME_MAX_LENGTH).toBe(80);
    expect(rbac.ROLE_DESCRIPTION_MAX_LENGTH).toBe(500);
    expect(rbac.SYSTEM_ROLE_IMMUTABLE_MESSAGE).toBe('Los roles de sistema no se pueden editar ni eliminar.');
    expect(rbac.RBAC_ERROR_CODES).toBe(rbacApi.RBAC_ERROR_CODES);
    expect(rbac.RBAC_ERROR_STATUS.RBAC_LAST_ADMIN).toBe(409);
    expect(rbac.roleKeys.list({ sort: 'name' })).toEqual(['rbac-roles', 'list', { sort: 'name' }]);
    expect(rbac.permissionKeys.all).toEqual(['rbac-permissions']);
    expect(rbac.effectivePermissionsKey).toEqual(['rbac-permissions', 'effective']);
    expect(rbac.ROLES_PAGE_SIZE).toBe(20);
    expect(rbac.ROLE_TYPE_LABELS).toEqual({ system: 'Sistema', custom: 'Personalizado' });
    expect(rbac.ROLE_SCOPE_LABELS).toEqual({ platform: 'Plataforma', tenant: 'Tenant' });
    for (const fn of [
      rbac.createRestRbacApi,
      rbac.RbacApiProvider,
      rbac.useRbacApi,
      rbac.useEffectivePermissions,
      rbac.useRbacPermissionKeys,
      rbac.useRolesList,
      rbac.RoleTypeBadge,
      rbac.RolesPage,
      rbac.RolesAuditPage,
      rbac.AuditEventsTable,
      rbac.useAuditEvents,
      rbac.RolesTable,
      rbac.RoleForm,
      rbac.useCreateRole,
      rbac.validateRoleForm,
      rbac.mapRoleServerError,
      rbac.useUpdateRole,
      rbac.useDeleteRole,
      rbac.useSetRolePermissions,
      rbac.useRolePermissions,
      rbac.usePermissionCatalog,
      rbac.PermissionMatrix,
      rbac.RolePermissionsPanel,
      rbac.buildPermissionMatrix,
      rbac.applyPermissionChanges,
      rbac.hasSamePermissions,
      rbac.isRoleMutable,
      rbac.usePermissionsGate,
      rbac.PermissionsErrorState,
      rbac.MembershipRolesPanel,
      rbac.MembershipRolesSection,
      rbac.useMembershipOptions,
      rbac.useRoleAssignments,
      rbac.useAssignRole,
      rbac.useRevokeRole,
      rbac.useSessionIdentity,
      rbac.useSessionTimeZone,
      rbac.NativeSelect,
    ]) {
      expect(typeof fn).toBe('function');
    }
  });

  it('expone los mocks por separado', () => {
    expect(mocks.MOCK_TENANT_ID).toBe('mock-tenant');
    expect(mocks.MOCK_OTHER_TENANT_ID).toBe('mock-other-tenant');
    expect(mocks.MOCK_ROLES).toEqual([...mocks.MOCK_PLATFORM_ROLES, ...mocks.MOCK_TENANT_ROLES]);
    expect(mocks.MOCK_PERMISSIONS.length).toBeGreaterThan(0);
    expect(mocks.MOCK_EFFECTIVE_PERMISSIONS.employee).toEqual([]);
    // Los permisos de notificaciones son de tenant (§12.4): ni plataforma ni autoservicio los reciben.
    const withNotifications = Object.entries(mocks.MOCK_EFFECTIVE_PERMISSIONS).map(([role, keys]) => [
      role,
      keys.filter((key) => key.startsWith('notifications:')),
    ]);
    expect(Object.fromEntries(withNotifications)).toEqual({
      tenant_admin: ['notifications:read', 'notifications:retry'],
      superadmin: [],
      employee: [],
    });
    expect(mocks.MOCK_SESSION_ROLE_IDS.tenant_admin).toBe('role-tenant-admin');
    expect(mocks.MOCK_ROLE_ASSIGNMENTS.map((assignment) => assignment.roleId)).toContain('role-tenant-supervisor');
    expect(mocks.createMockError({ status: 404, code: 'NOT_FOUND' })).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    for (const fn of [mocks.createMockRbacApi, mocks.deriveAuthorizationContext, mocks.buildRbacErrorEnvelope, mocks.mockErrorMessage]) {
      expect(typeof fn).toBe('function');
    }
  });
});
