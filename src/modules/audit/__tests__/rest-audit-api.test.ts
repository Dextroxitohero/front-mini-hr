import { createTestApi } from '@/shared/api/query/testing';
import { buildPage, createFetchMock, mockErrorResponse, mockJsonResponse, mockRawResponse } from '@/shared/api/testing';
import { createRestAuditApi, type AuditEvent } from '..';
import { createCsvClient } from '../api/csv-client';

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

describe('GET /audit-events/export', () => {
  const CSV = 'occurredAt,changes\r\n2027-01-01T18:30:00.000Z,"á ""x"""\r\n';
  const csvResponse = (body: string, contentType = 'text/csv; charset=utf-8') =>
    mockRawResponse(body, { headers: { 'Content-Type': contentType, 'X-Request-Id': 'req-export-1' } });
  function setupExport(...responses: Parameters<typeof createFetchMock>) {
    const { fetch, calls } = createFetchMock(...responses);
    return { rest: createRestAuditApi(undefined, createCsvClient({ baseUrl: 'https://gw.test', fetch })), calls };
  }

  it('devuelve el CSV tal cual, con los filtros y sin limit, cursor, sort ni tenant', async () => {
    const { rest, calls } = setupExport(csvResponse(CSV, 'Text/CSV;charset=UTF-8'));
    const filters = {
      actorId: 'usr-1',
      resourceType: 'role',
      resourceId: 'role-1',
      action: 'role.create',
      outcome: 'denied',
      requestId: 'req-1',
      from: '2026-12-01T06:00:00.000Z',
      to: '2026-12-31T06:00:00.000Z',
    } as const;
    const extra = { limit: 20, cursor: 'c1', sort: 'occurredAt', tenantId: 'otro' };
    await expect(rest.exportEvents({ ...filters, ...extra } as never)).resolves.toBe(CSV);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/v1/audit-events/export');
    expect(Object.fromEntries(url.searchParams)).toEqual(filters);
    expect(calls[0]!.init.method).toBe('GET');
    expect(calls[0]!.headers).toMatchObject({ Accept: 'text/csv, application/json', 'X-Request-Id': expect.any(String) });
  });

  it.each([
    ['JSON', csvResponse('{"items":[]}', 'application/json')],
    ['HTML', csvResponse('<html></html>', 'text/html')],
    ['sin Content-Type', mockRawResponse(CSV)],
    ['un CSV vacío', csvResponse('')],
    ['un 204', mockRawResponse('', { status: 204 })],
  ])('%s → INVALID_RESPONSE, sin el cuerpo recibido', async (_label, response) => {
    const error: unknown = await setupExport(response).rest.exportEvents().catch((reason: unknown) => reason);
    expect(error).toMatchObject({ code: 'INVALID_RESPONSE', isClientError: true });
    expect(JSON.stringify(error)).not.toMatch(/items|html|occurredAt/);
  });

  it('conserva el envelope de error, con details y folio', async () => {
    const details = [{ field: 'query', issue: 'too_long', limit: 10_000 }];
    const { rest } = setupExport(mockErrorResponse(422, 'AUDIT_EXPORT_TOO_LARGE', { details, requestId: 'req-422' }));
    await expect(rest.exportEvents()).rejects.toMatchObject({ status: 422, code: 'AUDIT_EXPORT_TOO_LARGE', details, requestId: 'req-422' });
  });

  it('espera 60 s, más que una petición normal, y entonces acaba en TIMEOUT', async () => {
    jest.useFakeTimers();
    try {
      const { rest, calls } = setupExport(
        (_url, { signal }) => new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('abort')))),
      );
      const settled = jest.fn();
      const result = rest.exportEvents().catch((reason: unknown) => reason).finally(settled);
      await jest.advanceTimersByTimeAsync(59_999);
      expect(calls[0]!.init.signal!.aborted).toBe(false);
      expect(settled).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      expect(await result).toMatchObject({ code: 'TIMEOUT', isClientError: true });
    } finally {
      jest.useRealTimers();
    }
  });

  it('red y cancelación', async () => {
    await expect(setupExport(() => Promise.reject(new Error('x'))).rest.exportEvents()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    const controller = new AbortController();
    controller.abort();
    const { rest, calls } = setupExport(csvResponse(CSV));
    await expect(rest.exportEvents({}, { signal: controller.signal })).rejects.toMatchObject({ code: 'ABORTED' });
    expect(calls).toHaveLength(0);
  });
});
