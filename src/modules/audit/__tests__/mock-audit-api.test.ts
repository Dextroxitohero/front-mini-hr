import { MOCK_SESSIONS } from '@/shared/auth';
import { AUDIT_ACTIONS, type AuditEventListParams } from '..';
import { buildMockAuditEvents, createMockAuditApi, type MockAuditApiOptions } from '../mocks';

const NOW = new Date('2027-01-01T12:00:00.000Z');
const create = (options: Partial<MockAuditApiOptions> = {}) =>
  createMockAuditApi({ session: MOCK_SESSIONS.tenantAdmin, now: () => NOW, ...options });
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

describe('ámbito (spec regla 6)', () => {
  it('tenant: solo sus eventos', async () => {
    const { items } = await create().listEvents({ limit: 100 });
    expect(new Set(items.map(({ tenantId }) => tenantId))).toEqual(new Set(['mock-tenant']));
  });

  it('plataforma: solo los de tenantId null', async () => {
    const api = create({ session: MOCK_SESSIONS.superadmin });
    const { items } = await api.listEvents();
    expect(items.map(({ id, tenantId }) => [id, tenantId])).toEqual([
      ['mock-audit-platform-001', null],
      ['mock-audit-platform-002', null],
    ]);
    await expect(api.getEvent('mock-audit-event-001')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('un id de otro ámbito y uno inexistente responden el mismo 404', async () => {
    for (const id of ['mock-audit-other-tenant-001', 'mock-audit-platform-001', 'no-existe']) {
      await expect(create().getEvent(id)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND', details: [] });
    }
    await expect(create().getEvent('mock-audit-event-001')).resolves.toMatchObject({ id: 'mock-audit-event-001' });
  });

  it('401 sin sesión, 403 para el empleado y errores forzados', async () => {
    await expect(create({ session: null }).listEvents()).rejects.toMatchObject({ status: 401 });
    await expect(create({ session: MOCK_SESSIONS.employee }).listEvents()).rejects.toMatchObject({ status: 403 });
    const failures = { getEvent: { status: 503, code: 'SERVICE_UNAVAILABLE' } };
    await expect(create({ failures }).getEvent('x')).rejects.toMatchObject({ status: 503 });
  });
});

describe('lista', () => {
  it('por defecto los últimos 30 días, del más reciente al más antiguo y por páginas', async () => {
    const api = create();
    const first = await api.listEvents();
    const second = await api.listEvents({ cursor: first.page.nextCursor! });
    const dates = [...first.items, ...second.items].map(({ occurredAt }) => occurredAt);
    expect(first.page).toMatchObject({ limit: 20, hasMore: true });
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
    expect(dates).toEqual([...dates].sort().reverse());
    expect(dates.at(-1)! >= ago(30)).toBe(true);
    expect(dates.length).toBeLessThan(45);
    expect((await api.listEvents({ from: ago(60), limit: 100, sort: 'occurredAt' })).items).toHaveLength(45);
  });

  it('cada filtro acota', async () => {
    const api = create();
    const filters: AuditEventListParams[] = [
      { action: 'role.update' },
      { outcome: 'denied' },
      { resourceType: 'role-assignment' },
      { resourceId: 'role-tenant-supervisor' },
      { requestId: 'mock-audit-event-req-003' },
    ];
    for (const filter of filters) {
      const { items } = await api.listEvents({ ...filter, limit: 100 });
      expect(items.length).toBeGreaterThan(0);
      items.forEach((item) => expect(item).toMatchObject(filter));
    }
    expect((await api.listEvents({ actorId: 'nadie' })).items).toEqual([]);
  });

  it('from es inclusivo y to exclusivo', async () => {
    const at = (id: string, occurredAt: string) => ({ ...buildMockAuditEvents(NOW)[0]!, id, occurredAt });
    const before = new Date(Date.parse(ago(1)) - 1).toISOString();
    const api = create({ events: [at('from', ago(2)), at('antes-de-to', before), at('to', ago(1))] });
    const { items } = await api.listEvents({ from: ago(2), to: ago(1) });
    expect(items.map(({ id }) => id)).toEqual(['antes-de-to', 'from']);
  });

  it.each<[AuditEventListParams, string, string]>([
    [{ limit: 0 }, 'limit', 'out_of_range'],
    [{ cursor: 'otro' }, 'cursor', 'invalid'],
    [{ action: 'role.archive' }, 'action', 'invalid'],
    [{ outcome: 'x' as 'denied' }, 'outcome', 'invalid'],
    [{ resourceType: 'tenant' }, 'resourceType', 'invalid'],
    [{ actorId: 'a\u0000' }, 'actorId', 'invalid'],
    [{ actorId: 'x'.repeat(129) }, 'actorId', 'invalid'],
    [{ resourceId: 'x'.repeat(258) }, 'resourceId', 'invalid'],
    [{ to: 'ayer' }, 'to', 'invalid'],
    [{ from: 'ayer' }, 'from', 'invalid'],
    [{ from: ago(1), to: ago(2) }, 'from', 'invalid'],
    [{ from: ago(367) }, 'from', 'out_of_range'],
  ])('%j → 400 VALIDATION_FAILED', async (params, field, issue) => {
    await expect(create().listEvents(params)).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED', details: [{ field, issue }] });
  });

  it('devuelve copias y respeta la cancelación', async () => {
    const api = create({ latencyMs: 5 });
    const event = await api.getEvent('mock-audit-event-001');
    event.changes.length = 0;
    event.actor.id = 'otro';
    await expect(api.getEvent('mock-audit-event-001')).resolves.toMatchObject({ actor: { id: 'mock-tenant-admin' }, changes: [{}, {}] });
    const controller = new AbortController();
    const pending = api.listEvents({}, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

describe('exportación', () => {
  const HEADER = 'occurredAt,actorType,actorId,action,resourceType,resourceId,tenantId,companyId,requestId,outcome,reason,changes';
  const BASE = { ...buildMockAuditEvents(NOW)[0]!, occurredAt: ago(1) };

  it('CSV del contrato: columnas, null vacío, cambios con «;», comillas y escape de fórmulas', async () => {
    const events = [
      { ...BASE, requestId: null, companyId: null },
      { ...BASE, id: 'b', occurredAt: ago(2), actor: { type: 'user', id: '=1+1' }, resourceId: '+a,"b"', requestId: '-x', outcome: 'denied', reason: '@r', changes: [] },
      { ...BASE, id: 'c', occurredAt: ago(3), actor: { type: 'system', id: null }, resourceId: '\tz', requestId: '\rz', changes: [] },
    ];
    expect(await create({ events }).exportEvents()).toBe(
      [
        HEADER,
        `${ago(1)},user,mock-tenant-admin,role.permissions.update,role,role-tenant-supervisor,mock-tenant,,,succeeded,,permissions:added;permissions:removed`,
        `${ago(2)},user,'=1+1,role.permissions.update,role,"'+a,""b""",mock-tenant,,'-x,denied,'@r,`,
        `${ago(3)},system,,role.permissions.update,role,'\tz,mock-tenant,,"'\rz",succeeded,,`,
        '',
      ].join('\r\n'),
    );
  });

  it('solo su ámbito, con los filtros y sin paginar; cada exportación queda registrada sin valores', async () => {
    const api = create();
    const lines = (await api.exportEvents({ from: ago(60) })).trimEnd().split('\r\n');
    expect(lines).toHaveLength(46);
    expect(lines.join()).not.toContain('mock-other-tenant');
    await api.exportEvents({ action: 'role.update', outcome: undefined });
    const { items } = await api.listEvents({ action: 'audit-export.create', from: ago(60), to: new Date(NOW.getTime() + 1).toISOString() });
    expect(items.map(({ changes }) => changes)).toEqual(
      expect.arrayContaining([[{ field: 'from', change: 'set' }], [{ field: 'action', change: 'set' }]]),
    );
    expect(items[0]).toMatchObject({ actor: { type: 'user' }, tenantId: 'mock-tenant', outcome: 'succeeded' });

    const platform = create({ session: MOCK_SESSIONS.superadmin });
    expect((await platform.exportEvents()).trimEnd().split('\r\n')).toHaveLength(3);
    const own = await platform.listEvents({ to: new Date(NOW.getTime() + 1).toISOString() });
    expect(own.items[0]).toMatchObject({ actor: { type: 'platform' }, tenantId: null, action: 'audit-export.create' });
  });

  it('hasta 10 000 filas; con una más, 422 con el límite y sin registrar nada', async () => {
    const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ ...BASE, id: String(index) }));
    await expect(create({ events: rows(10_000) }).exportEvents()).resolves.toContain(HEADER);
    const api = create({ events: rows(10_001) });
    await expect(api.exportEvents()).rejects.toMatchObject({
      status: 422,
      code: 'AUDIT_EXPORT_TOO_LARGE',
      details: [{ field: 'query', issue: 'too_long', limit: 10_000 }],
    });
    expect((await api.listEvents({ action: 'audit-export.create' })).items).toEqual([]);
  });

  it('autoriza y valida como la lista', async () => {
    await expect(create({ session: null }).exportEvents()).rejects.toMatchObject({ status: 401 });
    await expect(create({ session: MOCK_SESSIONS.employee }).exportEvents()).rejects.toMatchObject({ status: 403 });
    await expect(create().exportEvents({ from: ago(367) })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
  });
});

it('los fixtures cubren el vocabulario de la spec y una acción desconocida', () => {
  const actions = new Set(buildMockAuditEvents(NOW).map(({ action }) => action));
  expect([...actions].sort()).toEqual([...AUDIT_ACTIONS, 'role.archive'].sort());
});
