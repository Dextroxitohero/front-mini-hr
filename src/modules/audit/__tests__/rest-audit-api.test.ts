import { createTestApi } from '@/shared/api/query/testing';
import { buildPage, mockErrorResponse, mockJsonResponse } from '@/shared/api/testing';
import { createRestAuditApi, type AuditEvent } from '..';

const EVENT: AuditEvent = {
  id: 'evt-1',
  occurredAt: '2027-01-01T18:30:00.000Z',
  actor: { type: 'user', id: 'usr-1' },
  action: 'role.permissions.update',
  resourceType: 'role',
  resourceId: 'role-1',
  tenantId: 'mock-tenant',
  companyId: null,
  requestId: 'req-1',
  outcome: 'denied',
  reason: 'permission_not_held',
  changes: [{ field: 'permissions', change: 'added' }],
};

function setup(...responses: Parameters<typeof createTestApi>) {
  const { api, calls } = createTestApi(...responses);
  return { rest: createRestAuditApi(api), calls };
}
const without = (key: string) => Object.fromEntries(Object.entries(EVENT).filter(([name]) => name !== key));

describe('createRestAuditApi: endpoints de §13.2', () => {
  it('GET /audit-events con todos los filtros y la paginación, y nunca con un tenant', async () => {
    const page = buildPage([EVENT], { nextCursor: 'abc' });
    const { rest, calls } = setup(mockJsonResponse(page));
    const params = {
      actorId: 'usr-1',
      resourceType: 'role',
      resourceId: 'role-1',
      action: 'role.create',
      outcome: 'denied',
      requestId: 'req-1',
      from: '2026-12-01T06:00:00.000Z',
      to: '2026-12-31T05:59:59.999Z',
      cursor: 'c1',
      sort: '-occurredAt',
    } as const;
    await expect(rest.listEvents({ ...params, limit: 20, tenantId: 'otro' } as never)).resolves.toEqual(page);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/v1/audit-events');
    expect(Object.fromEntries(url.searchParams)).toEqual({ ...params, limit: '20' });
  });

  it('GET /audit-events sin parámetros no envía query', async () => {
    const { rest, calls } = setup(mockJsonResponse(buildPage([])));
    await rest.listEvents();
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/audit-events');
  });

  it('GET /audit-events/{eventId} codifica el id opaco', async () => {
    const { rest, calls } = setup(mockJsonResponse(EVENT));
    await expect(rest.getEvent('e/../x?y')).resolves.toEqual(EVENT);
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/audit-events/e%2F..%2Fx%3Fy');
  });

  it('propaga el 503 con su folio', async () => {
    const { rest } = setup(mockErrorResponse(503, 'SERVICE_UNAVAILABLE', { requestId: 'req-503' }));
    await expect(rest.listEvents()).rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-503' });
  });
});

describe('validación de la forma', () => {
  it.each<[string, unknown]>([
    ['null', null],
    ['una lista', [EVENT]],
    ...Object.keys(EVENT)
      .filter((key) => key !== 'reason')
      .map((key): [string, unknown] => [`sin ${key}`, without(key)]),
    ['id vacío', { ...EVENT, id: ' ' }],
    ['fecha sin zona', { ...EVENT, occurredAt: '2027-01-01T18:30:00' }],
    ['actor como texto', { ...EVENT, actor: 'usr-1' }],
    ['actor sin tipo', { ...EVENT, actor: { id: 'usr-1' } }],
    ['actor sin id', { ...EVENT, actor: { type: 'user' } }],
    ['resourceId numérico', { ...EVENT, resourceId: 5 }],
    ['reason no es texto', { ...EVENT, reason: {} }],
    ['changes no es lista', { ...EVENT, changes: {} }],
    ['un cambio null', { ...EVENT, changes: [null] }],
    ['un cambio sin field', { ...EVENT, changes: [{ change: 'set' }] }],
    ['un cambio sin change', { ...EVENT, changes: [{ field: 'name' }] }],
  ])('%s → INVALID_RESPONSE en el detalle y en la lista', async (_label, body) => {
    const error = { code: 'INVALID_RESPONSE', isClientError: true };
    await expect(setup(mockJsonResponse(body)).rest.getEvent('e')).rejects.toMatchObject(error);
    await expect(setup(mockJsonResponse(buildPage([EVENT, body]))).rest.listEvents()).rejects.toMatchObject(error);
  });

  it('admite los null del contrato y códigos nuevos (cambio compatible)', async () => {
    const event = {
      ...EVENT,
      actor: { type: 'robot', id: null },
      action: 'tenant.create',
      resourceType: 'tenant',
      resourceId: null,
      tenantId: null,
      requestId: null,
      outcome: 'partial',
      reason: null,
      changes: [],
    };
    await expect(setup(mockJsonResponse(event)).rest.getEvent('e')).resolves.toEqual(event);
  });

  it('reason puede faltar, y solo se conserva con denied', async () => {
    await expect(setup(mockJsonResponse(without('reason'))).rest.getEvent('e')).resolves.toEqual({ ...EVENT, reason: null });
    const succeeded = { ...EVENT, outcome: 'succeeded' };
    await expect(setup(mockJsonResponse(succeeded)).rest.getEvent('e')).resolves.toEqual({ ...succeeded, reason: null });
  });

  it('descarta todo valor: campos de más en el evento, el actor o los cambios, y un change desconocido', async () => {
    const leaky = {
      ...EVENT,
      payload: 'SECRETO',
      actor: { ...EVENT.actor, email: 'SECRETO' },
      changes: [
        { field: 'permissions', change: 'added', before: 'SECRETO', after: 'SECRETO' },
        { field: 'name', change: 'SECRETO' },
      ],
    };
    const event = await setup(mockJsonResponse(leaky)).rest.getEvent('e');
    expect(event).toEqual({ ...EVENT, changes: [...EVENT.changes, { field: 'name', change: 'unknown' }] });

    const error: unknown = await setup(mockJsonResponse({ ...leaky, id: null })).rest.getEvent('e').catch((reason: unknown) => reason);
    expect(`${JSON.stringify(error)} ${String(error)}`).not.toContain('SECRETO');
  });
});
