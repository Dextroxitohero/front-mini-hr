import { buildPage, mockErrorResponse, mockJsonResponse, mockNoContentResponse } from '@/shared/api/testing';
import { createTestApi } from '@/shared/api/query/testing';
import { createRestRbacApi, type AuthorizationContext } from '../api';
import { MOCK_TENANT_ROLES, deriveAuthorizationContext } from '../mocks';
import { MOCK_SESSIONS } from '@/shared/auth';

describe('createRestRbacApi (contrato §11)', () => {
  it('GET /permissions/effective', async () => {
    const context: AuthorizationContext = deriveAuthorizationContext(MOCK_SESSIONS.tenantAdmin);
    const { api, calls } = createTestApi(mockJsonResponse(context));

    await expect(createRestRbacApi(api).getEffectivePermissions()).resolves.toEqual(context);
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/permissions/effective');
  });

  it('GET /permissions', async () => {
    const { api, calls } = createTestApi(mockJsonResponse({ items: [] }));

    await expect(createRestRbacApi(api).listPermissions()).resolves.toEqual({ items: [] });
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/permissions');
  });

  it('GET /roles con limit, cursor, sort y type', async () => {
    const page = buildPage([...MOCK_TENANT_ROLES], { limit: 20, nextCursor: 'abc' });
    const { api, calls } = createTestApi(mockJsonResponse(page));

    await expect(
      createRestRbacApi(api).listRoles({ limit: 20, cursor: 'abc', sort: '-name', type: 'custom' }),
    ).resolves.toEqual(page);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/v1/roles');
    expect(Object.fromEntries(url.searchParams)).toEqual({ limit: '20', cursor: 'abc', sort: '-name', type: 'custom' });
  });

  it('GET /roles sin parámetros no envía query', async () => {
    const { api, calls } = createTestApi(mockJsonResponse(buildPage([])));

    await createRestRbacApi(api).listRoles();
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/roles');
  });

  it('propaga el envelope de error con código del módulo y folio', async () => {
    const { api } = createTestApi(mockErrorResponse(422, 'RBAC_SYSTEM_ROLE_IMMUTABLE', { requestId: 'req-422' }));

    await expect(createRestRbacApi(api).listRoles()).rejects.toMatchObject({
      status: 422,
      code: 'RBAC_SYSTEM_ROLE_IMMUTABLE',
      requestId: 'req-422',
    });
  });

  it('PATCH /roles/{roleId} con el cuerpo { name, description } (FE-05-007 / FE-05-002)', async () => {
    const role = { ...MOCK_TENANT_ROLES[3]!, name: 'Nómina central' };
    const { api, calls } = createTestApi(mockJsonResponse(role));

    await expect(createRestRbacApi(api).updateRole(role.id, { name: 'Nómina central' })).resolves.toEqual(role);
    expect(calls[0]!.url).toBe(`https://gw.test/api/v1/roles/${role.id}`);
    expect(calls[0]!.init.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ name: 'Nómina central' });
  });

  it('DELETE /roles/{roleId} → 204 sin cuerpo y codifica el id opaco', async () => {
    const { api, calls } = createTestApi(mockNoContentResponse());

    await expect(createRestRbacApi(api).deleteRole('rol/../x?y')).resolves.toBeUndefined();
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/roles/rol%2F..%2Fx%3Fy');
    expect(calls[0]!.init.method).toBe('DELETE');
  });

  it.each([
    [422, 'RBAC_SYSTEM_ROLE_IMMUTABLE'],
    [409, 'RBAC_ROLE_IN_USE'],
    [409, 'RBAC_LAST_ADMIN'],
    [404, 'NOT_FOUND'],
  ] as const)('DELETE propaga %i %s con folio', async (status, code) => {
    const { api } = createTestApi(mockErrorResponse(status, code, { requestId: `req-${code}` }));

    await expect(createRestRbacApi(api).deleteRole('role-x')).rejects.toMatchObject({ status, code, requestId: `req-${code}` });
  });

  it('PATCH propaga 422 RBAC_SYSTEM_ROLE_IMMUTABLE', async () => {
    const { api } = createTestApi(mockErrorResponse(422, 'RBAC_SYSTEM_ROLE_IMMUTABLE', { requestId: 'req-patch-422' }));

    await expect(createRestRbacApi(api).updateRole('role-tenant-admin', { name: 'x' })).rejects.toMatchObject({
      status: 422,
      code: 'RBAC_SYSTEM_ROLE_IMMUTABLE',
      requestId: 'req-patch-422',
    });
  });
});
