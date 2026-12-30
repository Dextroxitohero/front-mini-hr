import { isApiError } from '@/shared/api';
import { MOCK_SESSIONS } from '@/shared/auth';
import { MOCK_MEMBERSHIPS, MOCK_ROLE_ASSIGNMENTS, createMockRbacApi, listMockMemberships } from '../mocks';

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

const tenantApi = (options = {}) => createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, ...options });
const ADMIN = { membershipId: 'mock-membership-admin', roleId: 'role-tenant-admin' };
const NEW = 'mock-membership-new';
const PAYROLL = 'role-tenant-payroll';

describe('createMockRbacApi — asignaciones (FE-05-004, §11.2)', () => {
  it('asignar y revocar son idempotentes y lo refleja la lista', async () => {
    const api = tenantApi();
    const input = { membershipId: NEW, roleId: PAYROLL };
    const created = await api.createRoleAssignment(input);
    expect(created).toMatchObject({ ...input, assignedBy: MOCK_SESSIONS.tenantAdmin.userId });
    await expect(api.createRoleAssignment(input)).resolves.toEqual(created);
    expect((await api.listRoleAssignments(NEW)).items).toEqual([created]);

    await expect(api.deleteRoleAssignment(input)).resolves.toBeUndefined();
    await expect(api.deleteRoleAssignment(input)).resolves.toBeUndefined();
    expect((await api.listRoleAssignments(NEW)).items).toEqual([]);
  });

  it('un rol recién asignado cuenta como en uso y no se puede eliminar', async () => {
    const api = tenantApi();
    await api.createRoleAssignment({ membershipId: NEW, roleId: PAYROLL });
    expect(await captureError(api.deleteRole(PAYROLL))).toMatchObject({ code: 'RBAC_ROLE_IN_USE' });
  });

  it('último administrador → 409 RBAC_LAST_ADMIN sin cambios; con otro administrador sí se revoca', async () => {
    const api = tenantApi();
    expect(await captureError(api.deleteRoleAssignment(ADMIN))).toMatchObject({ status: 409, code: 'RBAC_LAST_ADMIN' });
    expect((await api.listRoleAssignments(ADMIN.membershipId)).items).toHaveLength(1);

    const second = { ...MOCK_ROLE_ASSIGNMENTS[0]!, membershipId: NEW };
    const twoAdmins = tenantApi({ assignments: [...MOCK_ROLE_ASSIGNMENTS, second] });
    await expect(twoAdmins.deleteRoleAssignment(ADMIN)).resolves.toBeUndefined();
  });

  it.each([
    ['con permisos que el actor no posee', 'role-tenant-supervisor', 422, 'RBAC_PRIVILEGE_ESCALATION'],
    ['de plataforma', 'role-platform-superadmin', 422, 'RBAC_SCOPE_MISMATCH'],
    ['de otro tenant', 'role-other-tenant-auditor', 404, 'NOT_FOUND'],
    ['inexistente', 'no-existe', 404, 'NOT_FOUND'],
  ])('asignar un rol %s → %s: %i %s sin cambios', async (_case, roleId, status, code) => {
    const api = tenantApi();
    expect(await captureError(api.createRoleAssignment({ membershipId: NEW, roleId }))).toMatchObject({ status, code });
    expect((await api.listRoleAssignments(NEW)).items).toEqual([]);
  });

  it.each(['mock-membership-other-tenant', 'no-existe'])('membresía %s → 404 en las tres operaciones', async (membershipId) => {
    const api = tenantApi();
    const input = { membershipId, roleId: PAYROLL };
    for (const call of [api.listRoleAssignments(membershipId), api.createRoleAssignment(input), api.deleteRoleAssignment(input)]) {
      expect(await captureError(call)).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    }
  });

  it.each([
    ['sin role-assignments:*', MOCK_SESSIONS.employee],
    ['en plataforma, aunque tenga las claves de tenant', { ...MOCK_SESSIONS.superadmin, roles: ['tenant_admin' as const] }],
  ])('%s → 403', async (_case, session) => {
    const api = createMockRbacApi({ session });
    for (const call of [api.listRoleAssignments(NEW), api.createRoleAssignment(ADMIN), api.deleteRoleAssignment(ADMIN)]) {
      expect(await captureError(call)).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    }
  });

  it('listMockMemberships: solo las del tenant de la sesión; ninguna en plataforma ni sin sesión', () => {
    const labels = listMockMemberships(MOCK_SESSIONS.tenantAdmin).map(({ id }) => id);
    expect(labels).toHaveLength(MOCK_MEMBERSHIPS.length - 1);
    expect(labels).not.toContain('mock-membership-other-tenant');
    expect(listMockMemberships(MOCK_SESSIONS.superadmin)).toEqual([]);
    expect(listMockMemberships(null)).toEqual([]);
  });
});
