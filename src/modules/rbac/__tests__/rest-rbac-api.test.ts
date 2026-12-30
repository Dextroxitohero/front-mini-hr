import { buildPage, mockErrorResponse, mockJsonResponse, mockNoContentResponse, mockRawResponse } from '@/shared/api/testing';
import { createTestApi } from '@/shared/api/query/testing';
import { createRestRbacApi, type AuthorizationContext } from '../api';
import { MOCK_AUDIT_EVENTS, MOCK_ROLE_ASSIGNMENTS, MOCK_TENANT_ROLES, deriveAuthorizationContext } from '../mocks';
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

  it('POST /roles con { name, description } y sin tenantId (FE-05-002)', async () => {
    const created = { ...MOCK_TENANT_ROLES[3]!, id: 'role-new', name: 'Reclutamiento', permissionCount: 0 };
    const { api, calls } = createTestApi(mockJsonResponse(created, { status: 201 }));

    await expect(createRestRbacApi(api).createRole({ name: 'Reclutamiento', description: 'Vacantes' })).resolves.toEqual(created);
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/roles');
    expect(calls[0]!.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ name: 'Reclutamiento', description: 'Vacantes' });
  });

  it.each([
    ['createRole', 400, 'VALIDATION_FAILED', [{ field: 'name', issue: 'too_long' }]],
    ['createRole', 409, 'CONFLICT', [{ field: 'name', issue: 'duplicate' }]],
    ['createRole', 422, 'RBAC_PRIVILEGE_ESCALATION', []],
    ['updateRole', 400, 'VALIDATION_FAILED', [{ field: 'description', issue: 'too_long' }]],
    ['updateRole', 409, 'CONFLICT', [{ field: 'name', issue: 'duplicate' }]],
    ['updateRole', 404, 'NOT_FOUND', []],
    ['updateRole', 403, 'FORBIDDEN', []],
  ] as const)('%s propaga %i %s con details y folio', async (operation, status, code, details) => {
    const { api } = createTestApi(mockErrorResponse(status, code, { requestId: `req-${code}`, details: [...details] }));
    const rest = createRestRbacApi(api);
    const call = operation === 'createRole' ? rest.createRole({ name: 'x' }) : rest.updateRole('role-x', { name: 'x' });

    await expect(call).rejects.toMatchObject({ status, code, requestId: `req-${code}`, details });
  });

  it('GET /roles/{roleId} devuelve permissionKeys y codifica el id opaco (FE-05-003)', async () => {
    const role = MOCK_TENANT_ROLES[2]!;
    const { api, calls } = createTestApi(mockJsonResponse(role));

    await expect(createRestRbacApi(api).getRole('rol/../x?y')).resolves.toEqual(role);
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/roles/rol%2F..%2Fx%3Fy');
    expect(calls[0]!.init.method).toBe('GET');
  });

  it('PUT /roles/{roleId}/permissions con el conjunto completo (FE-05-003)', async () => {
    const role = MOCK_TENANT_ROLES[2]!;
    const { api, calls } = createTestApi(mockJsonResponse(role));

    await expect(
      createRestRbacApi(api).setRolePermissions('rol/x', { permissionKeys: ['employees:read', 'roles:read'] }),
    ).resolves.toEqual(role);
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/roles/rol%2Fx/permissions');
    expect(calls[0]!.init.method).toBe('PUT');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ permissionKeys: ['employees:read', 'roles:read'] });
  });

  it.each([
    [422, 'RBAC_PRIVILEGE_ESCALATION'],
    [422, 'RBAC_SYSTEM_ROLE_IMMUTABLE'],
    [422, 'RBAC_UNKNOWN_PERMISSION'],
    [403, 'FORBIDDEN'],
  ] as const)('PUT de permisos propaga %i %s con folio', async (status, code) => {
    const { api } = createTestApi(mockErrorResponse(status, code, { requestId: `req-${code}` }));

    await expect(createRestRbacApi(api).setRolePermissions('role-x', { permissionKeys: [] })).rejects.toMatchObject({
      status,
      code,
      requestId: `req-${code}`,
    });
  });

  it('PATCH propaga 422 RBAC_SYSTEM_ROLE_IMMUTABLE', async () => {
    const { api } = createTestApi(mockErrorResponse(422, 'RBAC_SYSTEM_ROLE_IMMUTABLE', { requestId: 'req-patch-422' }));

    await expect(createRestRbacApi(api).updateRole('role-tenant-admin', { name: 'x' })).rejects.toMatchObject({
      status: 422,
      code: 'RBAC_SYSTEM_ROLE_IMMUTABLE',
      requestId: 'req-patch-422',
    });
  });

  it('GET /audit-events con resourceType, limit y cursor; descarta los campos fuera del tipo (FE-05-006)', async () => {
    const event = MOCK_AUDIT_EVENTS[0]!;
    const raw = { ...event, actorEmail: 'ana@example.invalid', changes: { permissionKeys: ['medical-records:read'] } };
    const { api, calls } = createTestApi(mockJsonResponse(buildPage([raw], { limit: 20, nextCursor: 'def' })));

    await expect(createRestRbacApi(api).listAuditEvents({ resourceType: 'role', limit: 20, cursor: 'abc' })).resolves.toEqual(
      buildPage([event], { limit: 20, nextCursor: 'def' }),
    );
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/v1/audit-events');
    expect(Object.fromEntries(url.searchParams)).toEqual({ resourceType: 'role', limit: '20', cursor: 'abc' });
  });

  it.each([404, 501])('GET /audit-events: un %i sin envelope conserva su estado', async (status) => {
    const { api } = createTestApi(mockRawResponse('<html></html>', { status }));

    await expect(createRestRbacApi(api).listAuditEvents({ resourceType: 'role' })).rejects.toMatchObject({ status });
  });

  it('GET /role-assignments?membershipId= (FE-05-004)', async () => {
    const list = { items: [...MOCK_ROLE_ASSIGNMENTS] };
    const { api, calls } = createTestApi(mockJsonResponse(list));

    await expect(createRestRbacApi(api).listRoleAssignments('m/1&x=2')).resolves.toEqual(list);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/v1/role-assignments');
    expect(Object.fromEntries(url.searchParams)).toEqual({ membershipId: 'm/1&x=2' });
  });

  it.each([201, 200])('POST /role-assignments: %i es éxito (idempotente) y el cuerpo solo lleva los dos ids', async (status) => {
    const assignment = MOCK_ROLE_ASSIGNMENTS[0]!;
    const { api, calls } = createTestApi(mockJsonResponse(assignment, { status }));

    const input = { membershipId: 'm-1', roleId: 'r-1', tenantId: 'otro' };
    await expect(createRestRbacApi(api).createRoleAssignment(input)).resolves.toEqual(assignment);
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/role-assignments');
    expect(calls[0]!.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ membershipId: 'm-1', roleId: 'r-1' });
  });

  it('DELETE /role-assignments/{membershipId}/{roleId} → 204 y codifica ambos ids', async () => {
    const { api, calls } = createTestApi(mockNoContentResponse());

    await expect(createRestRbacApi(api).deleteRoleAssignment({ membershipId: 'm/1', roleId: 'r?1' })).resolves.toBeUndefined();
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/role-assignments/m%2F1/r%3F1');
    expect(calls[0]!.init.method).toBe('DELETE');
  });

  it.each([
    ['createRoleAssignment', 422, 'RBAC_PRIVILEGE_ESCALATION'],
    ['createRoleAssignment', 422, 'RBAC_SCOPE_MISMATCH'],
    ['createRoleAssignment', 404, 'NOT_FOUND'],
    ['deleteRoleAssignment', 409, 'RBAC_LAST_ADMIN'],
    ['deleteRoleAssignment', 404, 'NOT_FOUND'],
  ] as const)('%s propaga %i %s con folio', async (operation, status, code) => {
    const { api } = createTestApi(mockErrorResponse(status, code, { requestId: `req-${code}` }));

    await expect(createRestRbacApi(api)[operation]({ membershipId: 'm-1', roleId: 'r-1' })).rejects.toMatchObject({
      status,
      code,
      requestId: `req-${code}`,
    });
  });
});
