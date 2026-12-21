import { isApiError } from '@/shared/api';
import { MOCK_SESSIONS } from '@/shared/auth';
import { MOCK_OTHER_TENANT_ID, MOCK_TENANT_ID, createMockRbacApi } from '../mocks';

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

describe('createMockRbacApi — POST /roles y validación de PATCH (FE-05-002, §11.2)', () => {
  it('crea un rol custom del tenant de la sesión, sin permisos, y aparece en la lista', async () => {
    const api = tenantApi();
    const created = await api.createRole({ name: '  Reclutamiento  ', description: 'Gestiona vacantes' });

    expect(created).toMatchObject({
      id: 'mock-role-created-1',
      name: 'Reclutamiento',
      description: 'Gestiona vacantes',
      type: 'custom',
      scope: 'tenant',
      tenantId: MOCK_TENANT_ID,
      permissionKeys: [],
      permissionCount: 0,
    });
    expect((await api.listRoles({ sort: 'name' })).items.map((role) => role.name)).toContain('Reclutamiento');
    expect((await api.createRole({ name: 'Otro' })).id).toBe('mock-role-created-2');
  });

  it('el tenant sale del contexto, nunca del cuerpo: otro tenant no ve el rol creado', async () => {
    const api = tenantApi();
    const forged = { name: 'Infiltrado', tenantId: MOCK_OTHER_TENANT_ID } as unknown as Parameters<typeof api.createRole>[0];
    expect((await api.createRole(forged)).tenantId).toBe(MOCK_TENANT_ID);

    const otherTenant = createMockRbacApi({
      session: { ...MOCK_SESSIONS.tenantAdmin, userId: 'other-admin', tenantId: MOCK_OTHER_TENANT_ID },
    });
    expect((await otherTenant.listRoles()).items.map((role) => role.name)).not.toContain('Infiltrado');
  });

  it.each([
    ['nombre vacío', { name: '' }, [{ field: 'name', issue: 'required' }]],
    ['solo espacios', { name: '   ' }, [{ field: 'name', issue: 'required' }]],
    ['nombre de 81', { name: 'a'.repeat(81) }, [{ field: 'name', issue: 'too_long' }]],
    ['descripción de 501', { name: 'Ok', description: 'd'.repeat(501) }, [{ field: 'description', issue: 'too_long' }]],
  ])('POST con %s → 400 VALIDATION_FAILED con details por campo', async (_case, input, details) => {
    const api = tenantApi();
    expect(await captureError(api.createRole(input))).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', details });
  });

  it('acepta los límites exactos (80 y 500)', async () => {
    const created = await tenantApi().createRole({ name: 'n'.repeat(80), description: 'd'.repeat(500) });
    expect(created.name).toHaveLength(80);
    expect(created.description).toHaveLength(500);
  });

  it('nombre duplicado en el tenant (sin distinguir mayúsculas ni acentos) → 409 CONFLICT en name', async () => {
    const api = tenantApi();
    expect(await captureError(api.createRole({ name: 'NOMINA' }))).toMatchObject({
      status: 409,
      code: 'CONFLICT',
      details: [{ field: 'name', issue: 'duplicate' }],
      message: 'Ya existe un rol con ese nombre.',
    });
    // Un nombre de otro tenant no choca.
    await expect(api.createRole({ name: 'Auditor externo' })).resolves.toMatchObject({ tenantId: MOCK_TENANT_ID });
  });

  it('sin roles:create (employee) o en plataforma (§11 sin clave) → 403 FORBIDDEN', async () => {
    const employee = createMockRbacApi({ session: MOCK_SESSIONS.employee });
    const superadmin = createMockRbacApi({ session: MOCK_SESSIONS.superadmin });
    expect(await captureError(employee.createRole({ name: 'X' }))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(await captureError(superadmin.createRole({ name: 'X' }))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('sin sesión → 401 UNAUTHENTICATED', async () => {
    expect(await captureError(createMockRbacApi({ session: null }).createRole({ name: 'X' }))).toMatchObject({ status: 401 });
  });

  it.each([['employees:read'], ['platform-roles:read']])(
    'permissionKeys con %s que el actor no posee o de plataforma → 422 RBAC_PRIVILEGE_ESCALATION',
    async (key) => {
      expect(await captureError(tenantApi().createRole({ name: 'Escala', permissionKeys: [key] }))).toMatchObject({
        status: 422,
        code: 'RBAC_PRIVILEGE_ESCALATION',
      });
    },
  );

  it('permissionKeys que el actor posee se aceptan', async () => {
    const created = await tenantApi().createRole({ name: 'Lector', permissionKeys: ['roles:read'] });
    expect(created).toMatchObject({ permissionKeys: ['roles:read'], permissionCount: 1 });
  });

  it('failures fuerza el error de createRole con folio', async () => {
    const api = createMockRbacApi({
      session: MOCK_SESSIONS.tenantAdmin,
      failures: { createRole: { status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-503' } },
    });
    expect(await captureError(api.createRole({ name: 'X' }))).toMatchObject({ status: 503, requestId: 'req-503' });
  });

  it('PATCH: nombre requerido si viene, descripción ≤ 500 y CONFLICT con otro rol; el propio nombre no choca', async () => {
    const api = tenantApi();
    expect(await captureError(api.updateRole('role-tenant-payroll', { name: '  ' }))).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ field: 'name', issue: 'required' }],
    });
    expect(await captureError(api.updateRole('role-tenant-payroll', { description: 'd'.repeat(501) }))).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ field: 'description', issue: 'too_long' }],
    });
    expect(await captureError(api.updateRole('role-tenant-payroll', { name: 'supervisor de sede' }))).toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    await expect(api.updateRole('role-tenant-payroll', { name: 'NÓMINA' })).resolves.toMatchObject({ name: 'NÓMINA' });
    await expect(api.updateRole('role-tenant-payroll', { description: 'Pagos' })).resolves.toMatchObject({ description: 'Pagos' });
  });

  it('PATCH de un rol de otro tenant → 404 NOT_FOUND sin revelar que existe', async () => {
    expect(await captureError(tenantApi().updateRole('role-other-tenant-auditor', { name: 'X' }))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });
});
