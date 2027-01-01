import { isApiError } from '@/shared/api';
import { MOCK_SESSIONS } from '@/shared/auth';
import type { RolePermissionsInput } from '../api';
import { MOCK_ROLES, createMockRbacApi } from '../mocks';

async function captureError(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (isApiError(error)) {
      return error;
    }
    throw error;
  }
  throw new Error('se esperaba un ApiError');
}

const tenantApi = () => createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin });
const PAYROLL = 'role-tenant-payroll';
const SUPERVISOR = 'role-tenant-supervisor';

describe('createMockRbacApi — permisos de un rol (FE-05-003, §11.2/§11.4)', () => {
  it('los fixtures son coherentes: permissionCount = nº de permissionKeys', () => {
    for (const role of MOCK_ROLES) {
      expect(role.permissionKeys).toHaveLength(role.permissionCount);
    }
    // Los administradores exportan la auditoría de su ámbito (§13.4).
    const keysOf = (id: string) => MOCK_ROLES.find((role) => role.id === id)?.permissionKeys;
    expect(keysOf('role-tenant-admin')).toContain('audit:export');
    expect(keysOf('role-platform-superadmin')).toContain('platform-audit:export');
  });

  describe('GET /roles/{roleId}', () => {
    it('incluye permissionKeys', async () => {
      await expect(tenantApi().getRole(SUPERVISOR)).resolves.toMatchObject({
        id: SUPERVISOR,
        permissionKeys: ['employees:read', 'roles:read'],
      });
    });

    it.each(['role-other-tenant-auditor', 'role-platform-superadmin', 'no-existe'])('%s → 404 NOT_FOUND', async (roleId) => {
      expect(await captureError(tenantApi().getRole(roleId))).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    });

    it('sin permiso de lectura → 403; en plataforma se lee con platform-roles:read', async () => {
      const employee = createMockRbacApi({ session: MOCK_SESSIONS.employee });
      expect(await captureError(employee.getRole(PAYROLL))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
      const platform = createMockRbacApi({ session: MOCK_SESSIONS.superadmin });
      expect((await platform.getRole('role-platform-superadmin')).permissionKeys).toHaveLength(5);
    });
  });

  describe('PUT /roles/{roleId}/permissions', () => {
    it('reemplaza el conjunto completo, ignora duplicados y lo reflejan detalle y lista', async () => {
      const api = tenantApi();
      const updated = await api.setRolePermissions(PAYROLL, { permissionKeys: ['roles:read', 'roles:create', 'roles:read'] });
      expect(updated).toMatchObject({ permissionKeys: ['roles:read', 'roles:create'], permissionCount: 2 });
      expect((await api.getRole(PAYROLL)).permissionKeys).toEqual(['roles:read', 'roles:create']);
      expect((await api.listRoles()).items.find((role) => role.id === PAYROLL)?.permissionCount).toBe(2);

      await api.setRolePermissions(PAYROLL, { permissionKeys: ['permissions:read'] });
      expect((await api.getRole(PAYROLL)).permissionKeys).toEqual(['permissions:read']);
    });

    it('es idempotente: el mismo conjunto no cambia updatedAt', async () => {
      const api = tenantApi();
      const before = await api.getRole(SUPERVISOR);
      const after = await api.setRolePermissions(SUPERVISOR, { permissionKeys: ['roles:read', 'employees:read'] });
      expect(after.updatedAt).toBe(before.updatedAt);
    });

    it.each([
      ['que el actor no posee', 'employees:read'],
      ['de plataforma', 'platform-roles:read'],
    ])('añadir un permiso %s → 422 RBAC_PRIVILEGE_ESCALATION sin cambios', async (_case, key) => {
      const api = tenantApi();
      expect(await captureError(api.setRolePermissions(PAYROLL, { permissionKeys: ['roles:read', key] }))).toMatchObject({
        status: 422,
        code: 'RBAC_PRIVILEGE_ESCALATION',
        message: 'No puedes otorgar permisos o roles que no posees.',
      });
      expect((await api.getRole(PAYROLL)).permissionKeys).toEqual([]);
    });

    it('conservar un permiso no poseído que el rol ya tenía no es escalamiento', async () => {
      const updated = await tenantApi().setRolePermissions(SUPERVISOR, { permissionKeys: ['employees:read'] });
      expect(updated.permissionKeys).toEqual(['employees:read']);
    });

    it.each(['role-tenant-admin', 'role-tenant-employee'])('rol system %s → 422 RBAC_SYSTEM_ROLE_IMMUTABLE', async (roleId) => {
      expect(await captureError(tenantApi().setRolePermissions(roleId, { permissionKeys: [] }))).toMatchObject({
        status: 422,
        code: 'RBAC_SYSTEM_ROLE_IMMUTABLE',
      });
    });

    it('claves fuera del catálogo → 422 RBAC_UNKNOWN_PERMISSION y details las lista', async () => {
      const error = await captureError(tenantApi().setRolePermissions(PAYROLL, { permissionKeys: ['roles:read', 'nada:hacer'] }));
      expect(error).toMatchObject({ status: 422, code: 'RBAC_UNKNOWN_PERMISSION' });
      expect(error.details).toEqual([{ field: 'permissionKeys', issue: 'unknown_permission', key: 'nada:hacer' }]);
    });

    it('valida el conjunto completo: conservar una clave desconocida que el rol ya tenía → 422; quitarla se acepta', async () => {
      const role = { ...MOCK_ROLES.find(({ id }) => id === PAYROLL)!, permissionKeys: ['legacy:read'], permissionCount: 1 };
      const api = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, roles: [role] });
      const error = await captureError(api.setRolePermissions(PAYROLL, { permissionKeys: ['legacy:read', 'roles:read'] }));
      expect(error).toMatchObject({ status: 422, code: 'RBAC_UNKNOWN_PERMISSION' });
      expect(error.details).toEqual([{ field: 'permissionKeys', issue: 'unknown_permission', key: 'legacy:read' }]);
      expect((await api.getRole(PAYROLL)).permissionKeys).toEqual(['legacy:read']);
      expect((await api.setRolePermissions(PAYROLL, { permissionKeys: ['roles:read'] })).permissionKeys).toEqual(['roles:read']);
    });

    it.each([
      [{}, 'required'],
      [{ permissionKeys: 'roles:read' }, 'invalid_type'],
      [{ permissionKeys: [1] }, 'invalid_type'],
    ])('cuerpo %j → 400 VALIDATION_FAILED (%s)', async (body, issue) => {
      const error = await captureError(tenantApi().setRolePermissions(PAYROLL, body as unknown as RolePermissionsInput));
      expect(error).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
      expect(error.details).toEqual([{ field: 'permissionKeys', issue }]);
    });

    it('rol de otro tenant → 404; sin roles:update → 403; plataforma → siempre 403 (§11.4)', async () => {
      const input = { permissionKeys: [] };
      expect(await captureError(tenantApi().setRolePermissions('role-other-tenant-auditor', input))).toMatchObject({ code: 'NOT_FOUND' });
      const employee = createMockRbacApi({ session: MOCK_SESSIONS.employee });
      expect(await captureError(employee.setRolePermissions(PAYROLL, input))).toMatchObject({ status: 403 });
      const session = { ...MOCK_SESSIONS.superadmin, roles: ['superadmin' as const, 'tenant_admin' as const] };
      const platform = createMockRbacApi({ session });
      expect(await captureError(platform.setRolePermissions('role-platform-superadmin', input))).toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
      });
    });
  });
});
