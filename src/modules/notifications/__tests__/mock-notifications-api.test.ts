import { MOCK_SESSIONS } from '@/shared/auth';
import { NOTIFICATION_STATUSES } from '..';
import { parseNotificationMessage, parseNotificationPreferenceList } from '../api/parse';
import { MOCK_NOTIFICATION_MESSAGES, MOCK_NOTIFICATION_PREFERENCES, createMockNotificationsApi } from '../mocks';

const { tenantAdmin, employee, superadmin } = MOCK_SESSIONS;
const RETRYABLE = 'mock-notification-failed-retryable';
const OTHER_TENANT = 'mock-notification-other-tenant';
const tenantApi = () => createMockNotificationsApi({ session: tenantAdmin });

describe('fixtures', () => {
  it('cumplen el contrato que valida el cliente, con el destinatario enmascarado', () => {
    for (const { message } of MOCK_NOTIFICATION_MESSAGES) {
      expect(parseNotificationMessage(message)).toEqual(message);
      expect(message.recipient).not.toBeNull();
    }
    const list = { items: [...MOCK_NOTIFICATION_PREFERENCES] };
    expect(parseNotificationPreferenceList(list)).toEqual(list);
  });

  it('cubren todos los estados, failed con y sin reintento, y tipos críticos', () => {
    const messages = MOCK_NOTIFICATION_MESSAGES.filter(({ tenantId }) => tenantId === tenantAdmin.tenantId).map(({ message }) => message);
    expect(new Set(messages.map(({ status }) => status))).toEqual(new Set(NOTIFICATION_STATUSES));
    expect(new Set(messages.filter(({ status }) => status === 'failed').map(({ retryable }) => retryable))).toEqual(new Set([true, false]));
    expect(MOCK_NOTIFICATION_PREFERENCES.filter(({ critical }) => critical).map(({ eventType }) => eventType)).toEqual([
      'otp',
      'password-recovery',
    ]);
  });
});

describe('autorización y aislamiento', () => {
  it('sin sesión, 401 en todas las operaciones', async () => {
    const api = createMockNotificationsApi({ session: null });
    for (const call of [
      api.listMessages(),
      api.getMessage(RETRYABLE),
      api.retryMessage(RETRYABLE),
      api.getPreferences(),
      api.updatePreferences({ items: [] }),
    ]) {
      await expect(call).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    }
  });

  it.each([employee, superadmin])('$scope: sin acceso a los mensajes, con sus preferencias', async (session) => {
    const api = createMockNotificationsApi({ session });
    await expect(api.listMessages()).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(api.getPreferences()).resolves.toEqual({ items: MOCK_NOTIFICATION_PREFERENCES });
  });

  it('un mensaje de otro tenant no se lista y responde 404', async () => {
    const api = tenantApi();
    const { items } = await api.listMessages();
    expect(items.map(({ id }) => id)).not.toContain(OTHER_TENANT);
    await expect(api.getMessage(OTHER_TENANT)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(api.retryMessage(OTHER_TENANT)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});

describe('mensajes', () => {
  it('pagina por cursor del más reciente al más antiguo, y al revés con sort=createdAt', async () => {
    const api = tenantApi();
    const all = (await api.listMessages()).items.map(({ id }) => id);
    const first = await api.listMessages({ limit: 3 });
    expect(first.page).toMatchObject({ limit: 3, hasMore: true });
    const second = await api.listMessages({ limit: 3, cursor: first.page.nextCursor! });
    expect(second.page).toEqual({ limit: 3, hasMore: false, nextCursor: null });
    expect([...first.items, ...second.items].map(({ id }) => id)).toEqual(all);
    expect(all[0]).toBe('mock-notification-queued');
    expect((await api.listMessages({ sort: 'createdAt' })).items.map(({ id }) => id)).toEqual([...all].reverse());
  });

  it('filtra por estado, canal y tipo', async () => {
    const api = tenantApi();
    expect((await api.listMessages({ status: 'failed' })).items).toHaveLength(2);
    expect((await api.listMessages({ channel: 'sms' })).items).toEqual([]);
    expect((await api.listMessages({ eventType: 'otp' })).items.map(({ id }) => id)).toEqual(['mock-notification-sent']);
  });

  it.each([{ limit: 0 }, { limit: 101 }, { cursor: 'ajeno' }, { cursor: 'mock-notifications-cursor:-1' }])(
    'parámetros inválidos %j → 400',
    async (params) => {
      await expect(tenantApi().listMessages(params)).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    },
  );

  it('reintentar lo devuelve a la cola una sola vez; el resto da 409', async () => {
    const api = tenantApi();
    await expect(api.retryMessage(RETRYABLE)).resolves.toMatchObject({ status: 'queued', retryable: false });
    await expect(api.getMessage(RETRYABLE)).resolves.toMatchObject({ status: 'queued' });
    for (const id of [RETRYABLE, 'mock-notification-failed']) {
      await expect(api.retryMessage(id)).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
    }
    // Otra instancia no comparte el cambio.
    await expect(tenantApi().getMessage(RETRYABLE)).resolves.toMatchObject({ status: 'failed' });
  });
});

describe('preferencias', () => {
  const allowedOf = async (api: ReturnType<typeof tenantApi>, eventType: string) =>
    (await api.getPreferences()).items.find((item) => item.eventType === eventType)?.allowed;

  it('reemplaza solo las indicadas', async () => {
    const api = tenantApi();
    await api.updatePreferences({
      items: [
        { eventType: 'welcome', channel: 'email', allowed: true },
        { eventType: 'otp', channel: 'email', allowed: true },
      ],
    });
    expect(await allowedOf(api, 'welcome')).toBe(true);
    expect(await allowedOf(api, 'invitation')).toBe(true);
  });

  it('desactivar un crítico → 422 y no cambia nada', async () => {
    const api = tenantApi();
    const items = [
      { eventType: 'invitation', channel: 'email', allowed: false },
      { eventType: 'otp', channel: 'email', allowed: false },
    ];
    await expect(api.updatePreferences({ items })).rejects.toMatchObject({
      status: 422,
      code: 'NOTIFICATIONS_CRITICAL_PREFERENCE',
      details: [{ field: 'items', issue: 'critical_preference', eventType: 'otp' }],
    });
    expect(await allowedOf(api, 'invitation')).toBe(true);
  });

  it('una combinación desconocida → 400', async () => {
    const items = [{ eventType: 'welcome', channel: 'sms', allowed: true }];
    await expect(tenantApi().updatePreferences({ items })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
  });
});

describe('latencia, cancelación y errores forzados', () => {
  it('responde tras la latencia', async () => {
    const api = createMockNotificationsApi({ session: tenantAdmin, latencyMs: 5 });
    await expect(api.getPreferences()).resolves.toBeDefined();
  });

  it('respeta la cancelación, antes y durante la espera', async () => {
    const api = createMockNotificationsApi({ session: tenantAdmin, latencyMs: 10_000 });
    await expect(api.listMessages({}, { signal: AbortSignal.abort() })).rejects.toMatchObject({ code: 'ABORTED' });
    const controller = new AbortController();
    const pending = api.listMessages({}, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('failures fuerza el error indicado', async () => {
    const failures = { listMessages: { status: 503, code: 'SERVICE_UNAVAILABLE' } };
    const api = createMockNotificationsApi({ session: tenantAdmin, failures });
    await expect(api.listMessages()).rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
  });
});
