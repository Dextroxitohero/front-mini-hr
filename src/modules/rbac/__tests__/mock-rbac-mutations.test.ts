import { isApiError } from '@/shared/api';
import { MOCK_SESSIONS } from '@/shared/auth';
import { MOCK_ROLES, MOCK_TENANT_ROLES, createMockRbacApi } from '../mocks';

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

async function tenantRoleNames(api = tenantApi()) {
  return (await api.listRoles({ sort: 'name' })).items.map((role) => role.name);
}

describe('createMockRbacApi — mutaciones (FE-05-007, §11.2)', () => {
  describe('roles de sistema inmutables (regla 4): el servidor simulado lo hace cumplir aunque la UI lo bloquee', () => {
    it.each(['role-tenant-admin', 'role-tenant-employee'])('PATCH %s → 422 RBAC_SYSTEM_ROLE_IMMUTABLE sin cambios', async (roleId) => {
      const api = tenantApi();
      const error = await captureError(api.updateRole(roleId, { name: 'Renombrado' }));
      expect(error).toMatchObject({ status: 422, code: 'RBAC_SYSTEM_ROLE_IMMUTABLE' });
      expect(error.message).toBe('Los roles de sistema no se pueden modificar.');
      expect(error.requestId).toEqual(expect.any(String));
      expect(await tenantRoleNames(api)).toEqual(['Administrador', 'Empleado', 'Nómina', 'Supervisor de sede']);
    });

    it('DELETE de un rol de sistema → 422 RBAC_SYSTEM_ROLE_IMMUTABLE y el rol sigue existiendo', async () => {
      const api = tenantApi();
      // Sin asignaciones, para comprobar que la inmutabilidad se evalúa antes que "en uso".
      const unassigned = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, assignments: [] });
      expect(await captureError(api.deleteRole('role-tenant-admin'))).toMatchObject({ code: 'RBAC_SYSTEM_ROLE_IMMUTABLE' });
      expect(await captureError(unassigned.deleteRole('role-tenant-employee'))).toMatchObject({ code: 'RBAC_SYSTEM_ROLE_IMMUTABLE' });
      expect(await tenantRoleNames(api)).toContain('Administrador');
    });
  });

  it('DELETE de un rol personalizado con asignaciones activas → 409 RBAC_ROLE_IN_USE', async () => {
    const api = tenantApi();
    const error = await captureError(api.deleteRole('role-tenant-supervisor'));
    expect(error).toMatchObject({ status: 409, code: 'RBAC_ROLE_IN_USE', message: 'El rol tiene asignaciones activas.' });
    expect(await tenantRoleNames(api)).toContain('Supervisor de sede');

    // Sin asignaciones sí se elimina.
    const unassigned = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, assignments: [] });
    await expect(unassigned.deleteRole('role-tenant-supervisor')).resolves.toBeUndefined();
  });

  it('DELETE de un rol personalizado sin asignaciones → 204 y desaparece de la lista; repetirlo → 404', async () => {
    const api = tenantApi();
    await expect(api.deleteRole('role-tenant-payroll')).resolves.toBeUndefined();
    expect(await tenantRoleNames(api)).toEqual(['Administrador', 'Empleado', 'Supervisor de sede']);
    expect(await captureError(api.deleteRole('role-tenant-payroll'))).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('el estado es por instancia: no muta los fixtures ni otras instancias', async () => {
    await tenantApi().deleteRole('role-tenant-payroll');
    expect(await tenantRoleNames()).toContain('Nómina');
    expect(MOCK_TENANT_ROLES.map((role) => role.id)).toContain('role-tenant-payroll');
    expect(MOCK_ROLES).toHaveLength(6);
  });

  describe('aislamiento por tenant y por ámbito', () => {
    it('rol de otro tenant → 404 NOT_FOUND (sin revelar que existe) en PATCH y DELETE', async () => {
      const api = tenantApi();
      expect(await captureError(api.updateRole('role-other-tenant-auditor', { name: 'x' }))).toMatchObject({ status: 404, code: 'NOT_FOUND' });
      expect(await captureError(api.deleteRole('role-other-tenant-auditor'))).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    });

    it('rol de plataforma desde un tenant o id inexistente → 404', async () => {
      const api = tenantApi();
      expect(await captureError(api.deleteRole('role-platform-superadmin'))).toMatchObject({ code: 'NOT_FOUND' });
      expect(await captureError(api.updateRole('no-existe', { name: 'x' }))).toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('autorización', () => {
    it('sin sesión → 401', async () => {
      const api = createMockRbacApi({ session: null });
      expect(await captureError(api.deleteRole('role-tenant-payroll'))).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
      expect(await captureError(api.updateRole('role-tenant-payroll', {}))).toMatchObject({ status: 401 });
    });

    it('employee sin roles:update/roles:delete → 403 FORBIDDEN', async () => {
      const api = createMockRbacApi({ session: MOCK_SESSIONS.employee });
      expect(await captureError(api.updateRole('role-tenant-payroll', { name: 'x' }))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
      expect(await captureError(api.deleteRole('role-tenant-payroll'))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    });

    it('en plataforma no hay claves de edición/borrado en §11 → 403 aunque el contexto tenga roles:update/roles:delete', async () => {
      const session = { ...MOCK_SESSIONS.superadmin, roles: ['superadmin' as const, 'tenant_admin' as const] };
      const api = createMockRbacApi({ session });
      expect((await api.getEffectivePermissions()).permissions).toEqual(expect.arrayContaining(['roles:update', 'roles:delete']));
      expect(await captureError(api.updateRole('role-platform-superadmin', { name: 'x' }))).toMatchObject({ code: 'FORBIDDEN' });
      expect(await captureError(api.deleteRole('role-platform-superadmin'))).toMatchObject({ code: 'FORBIDDEN' });
    });

    it('el 403 se evalúa antes que la existencia del rol (no filtra ids)', async () => {
      const api = createMockRbacApi({ session: MOCK_SESSIONS.employee });
      expect(await captureError(api.deleteRole('role-other-tenant-auditor'))).toMatchObject({ code: 'FORBIDDEN' });
    });
  });

  describe('PATCH de un rol personalizado', () => {
    it('actualiza nombre (recortado) y descripción, y la lista lo refleja', async () => {
      const api = tenantApi();
      const updated = await api.updateRole('role-tenant-payroll', { name: '  Nómina central  ', description: 'Pagos' });
      expect(updated).toMatchObject({ id: 'role-tenant-payroll', name: 'Nómina central', description: 'Pagos', type: 'custom' });
      expect(updated.updatedAt).not.toBe(MOCK_TENANT_ROLES[3]!.updatedAt);
      expect(await tenantRoleNames(api)).toContain('Nómina central');
    });

    it('cuerpo vacío no cambia nombre ni descripción; mismo nombre propio no es conflicto', async () => {
      const api = tenantApi();
      await expect(api.updateRole('role-tenant-payroll', {})).resolves.toMatchObject({ name: 'Nómina' });
      await expect(api.updateRole('role-tenant-payroll', { name: 'nómina' })).resolves.toMatchObject({ name: 'nómina' });
    });

    it.each([
      [{ name: '   ' }, 'name', 'required'],
      [{ name: 'x'.repeat(81) }, 'name', 'too_long'],
      [{ description: 'x'.repeat(501) }, 'description', 'too_long'],
    ])('%j → 400 VALIDATION_FAILED', async (input, field, issue) => {
      const error = await captureError(tenantApi().updateRole('role-tenant-payroll', input));
      expect(error).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
      expect(error.details).toEqual([{ field, issue }]);
    });

    it('nombre duplicado en el tenant (sin distinguir mayúsculas/acentos) → 409 CONFLICT', async () => {
      const error = await captureError(tenantApi().updateRole('role-tenant-payroll', { name: 'supervisor de sede' }));
      expect(error).toMatchObject({ status: 409, code: 'CONFLICT', message: 'Ya existe un rol con ese nombre.' });
      expect(error.details).toEqual([{ field: 'name', issue: 'duplicate' }]);
    });

    it('un nombre igual al de un rol de otro tenant no es conflicto (aislamiento)', async () => {
      await expect(tenantApi().updateRole('role-tenant-payroll', { name: 'Auditor externo' })).resolves.toMatchObject({
        name: 'Auditor externo',
      });
    });
  });

  it('puede forzar errores de las mutaciones (p. ej. RBAC_LAST_ADMIN) con folio', async () => {
    const api = createMockRbacApi({
      session: MOCK_SESSIONS.tenantAdmin,
      failures: { deleteRole: { status: 409, code: 'RBAC_LAST_ADMIN', requestId: 'req-last-admin' } },
    });
    expect(await captureError(api.deleteRole('role-tenant-payroll'))).toMatchObject({
      status: 409,
      code: 'RBAC_LAST_ADMIN',
      requestId: 'req-last-admin',
      message: 'No se puede quitar el último administrador activo.',
    });
    expect(await tenantRoleNames(api)).toContain('Nómina');
  });
});
