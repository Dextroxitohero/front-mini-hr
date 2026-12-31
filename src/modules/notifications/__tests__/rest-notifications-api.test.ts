import { createTestApi } from '@/shared/api/query/testing';
import { buildPage, mockErrorResponse, mockJsonResponse } from '@/shared/api/testing';
import {
  createRestNotificationsApi,
  isMaskedRecipient,
  NOTIFICATIONS_CRITICAL_PREFERENCE,
  notificationMessageKeys,
  notificationPreferenceKeys,
} from '..';
import { MOCK_NOTIFICATION_MESSAGES, MOCK_NOTIFICATION_PREFERENCES } from '../mocks';

const MESSAGES = MOCK_NOTIFICATION_MESSAGES.map(({ message }) => message);
const MESSAGE = MESSAGES.find(({ status, retryable }) => status === 'failed' && retryable)!;
const PREFERENCES = { items: [...MOCK_NOTIFICATION_PREFERENCES] };

function setup(...responses: Parameters<typeof createTestApi>) {
  const { api, calls } = createTestApi(...responses);
  return { rest: createRestNotificationsApi(api), calls };
}
const without = (key: string) => Object.fromEntries(Object.entries(MESSAGE).filter(([name]) => name !== key));

describe('createRestNotificationsApi: endpoints de §12.2', () => {
  it('GET /notifications/messages con filtros y paginación', async () => {
    const page = buildPage(MESSAGES, { nextCursor: 'abc' });
    const { rest, calls } = setup(mockJsonResponse(page));
    await expect(
      rest.listMessages({ status: 'failed', channel: 'email', eventType: 'otp', limit: 20, cursor: 'c1', sort: '-createdAt' }),
    ).resolves.toEqual(page);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/v1/notifications/messages');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      status: 'failed',
      channel: 'email',
      eventType: 'otp',
      limit: '20',
      cursor: 'c1',
      sort: '-createdAt',
    });
  });

  it('GET /notifications/messages sin parámetros no envía query', async () => {
    const { rest, calls } = setup(mockJsonResponse(buildPage([])));
    await rest.listMessages();
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/notifications/messages');
  });

  it('GET /notifications/messages/{messageId} codifica el id opaco', async () => {
    const { rest, calls } = setup(mockJsonResponse(MESSAGE));
    await expect(rest.getMessage('m/../x?y')).resolves.toEqual(MESSAGE);
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/notifications/messages/m%2F..%2Fx%3Fy');
  });

  it('POST /notifications/messages/{messageId}/retry → 202, sin cuerpo', async () => {
    const queued = { ...MESSAGE, status: 'queued', retryable: false };
    const { rest, calls } = setup(mockJsonResponse(queued, { status: 202 }));
    await expect(rest.retryMessage(MESSAGE.id)).resolves.toEqual(queued);
    expect(calls[0]!.url).toBe(`https://gw.test/api/v1/notifications/messages/${MESSAGE.id}/retry`);
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.body).toBeUndefined();
  });

  it('GET /notification-preferences', async () => {
    const { rest, calls } = setup(mockJsonResponse(PREFERENCES));
    await expect(rest.getPreferences()).resolves.toEqual(PREFERENCES);
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/notification-preferences');
  });

  it('PUT /notification-preferences envía solo eventType, channel y allowed', async () => {
    const { rest, calls } = setup(mockJsonResponse(PREFERENCES));
    await expect(rest.updatePreferences(PREFERENCES)).resolves.toEqual(PREFERENCES);
    expect(calls[0]!.init.method).toBe('PUT');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      items: PREFERENCES.items.map(({ eventType, channel, allowed }) => ({ eventType, channel, allowed })),
    });
  });

  it('propaga el error del módulo con sus detalles y su folio', async () => {
    const details = [{ field: 'items', issue: 'critical_preference', eventType: 'otp' }];
    const { rest } = setup(mockErrorResponse(422, NOTIFICATIONS_CRITICAL_PREFERENCE, { details, requestId: 'req-422' }));
    await expect(rest.updatePreferences({ items: [] })).rejects.toMatchObject({
      status: 422,
      code: 'NOTIFICATIONS_CRITICAL_PREFERENCE',
      details,
      requestId: 'req-422',
    });
  });

  it('las keys de mensajes y preferencias no se solapan', () => {
    expect(notificationMessageKeys.all).not.toEqual(notificationPreferenceKeys.all);
  });
});

describe('validación de la forma', () => {
  const INVALID: [string, unknown][] = [
    ['null', null],
    ['una lista', [MESSAGE]],
    ...Object.keys(MESSAGE).map((key): [string, unknown] => [`sin ${key}`, without(key)]),
    ['id vacío', { ...MESSAGE, id: ' ' }],
    ['status no es texto', { ...MESSAGE, status: 3 }],
    ['recipient no es texto', { ...MESSAGE, recipient: 5 }],
    ['attempts negativo', { ...MESSAGE, attempts: -1 }],
    ['templateVersion decimal', { ...MESSAGE, templateVersion: 1.5 }],
    ['createdAt sin zona', { ...MESSAGE, createdAt: '2026-12-31T18:30:00' }],
    ['sentAt no es fecha', { ...MESSAGE, sentAt: 'ayer' }],
    ['retryable como texto', { ...MESSAGE, retryable: 'true' }],
  ];

  it.each(INVALID)('mensaje inválido (%s) → INVALID_RESPONSE en detalle, reintento y lista', async (_label, body) => {
    const error = { code: 'INVALID_RESPONSE', isClientError: true };
    await expect(setup(mockJsonResponse(body)).rest.getMessage('m')).rejects.toMatchObject(error);
    await expect(setup(mockJsonResponse(body)).rest.retryMessage('m')).rejects.toMatchObject(error);
    await expect(setup(mockJsonResponse(buildPage([MESSAGE, body]))).rest.listMessages()).rejects.toMatchObject(error);
  });

  it.each([
    ['null', null],
    ['sin items', {}],
    ['item null', { items: [null] }],
    ['eventType vacío', { items: [{ ...PREFERENCES.items[0], eventType: '' }] }],
    ['sin critical', { items: [{ eventType: 'otp', channel: 'email', allowed: true }] }],
    ['allowed como texto', { items: [{ ...PREFERENCES.items[0], allowed: 'true' }] }],
    ['crítico desactivado', { items: [{ eventType: 'otp', channel: 'email', allowed: false, critical: true }] }],
  ])('preferencias inválidas (%s) → INVALID_RESPONSE', async (_label, body) => {
    const error = { code: 'INVALID_RESPONSE' };
    await expect(setup(mockJsonResponse(body)).rest.getPreferences()).rejects.toMatchObject(error);
    await expect(setup(mockJsonResponse(body)).rest.updatePreferences({ items: [] })).rejects.toMatchObject(error);
  });

  it('acepta estados y tipos de evento nuevos (cambio compatible)', async () => {
    const future = { ...MESSAGE, status: 'bounced', eventType: 'payslip', retryable: false };
    await expect(setup(mockJsonResponse(future)).rest.getMessage('m')).resolves.toEqual(future);
  });

  it('retryable solo se conserva con failed', async () => {
    const { rest } = setup(mockJsonResponse({ ...MESSAGE, status: 'sent', retryable: true }));
    await expect(rest.getMessage('m')).resolves.toMatchObject({ status: 'sent', retryable: false });
  });

  it('descarta los campos que no son del contrato', async () => {
    const { rest } = setup(mockJsonResponse({ ...MESSAGE, body: 'Tu código es 123456', otp: '123456' }));
    await expect(rest.getMessage('m')).resolves.toEqual(MESSAGE);
  });
});

describe('recipient: solo pasa lo que viene enmascarado', () => {
  it.each(['j***@m***.com', 'a***@e***.mx', '7***@3***.io', 'ñ***@m***.méxico', `j***@d***.${'a'.repeat(63)}`])('%s se muestra tal cual', async (recipient) => {
    expect(isMaskedRecipient(recipient)).toBe(true);
    await expect(setup(mockJsonResponse({ ...MESSAGE, recipient })).rest.getMessage('m')).resolves.toMatchObject({ recipient });
  });

  it.each([
    ['dirección completa', 'juan.perez@empresa.com'],
    ['dominio en claro', 'j***@empresa.com'],
    ['nombre en claro', 'juan.perez@d***.com'],
    ['dos caracteres del nombre', 'ju***@d***.com'],
    ['dos caracteres del dominio', 'j***@do***.com'],
    ['carácter visible tras la máscara', 'j***z@d***.com'],
    ['carácter visible tras la máscara del dominio', 'j***@d***o.com'],
    ['sin carácter visible', '***@***.com'],
    ['menos de tres asteriscos', 'j**@d**.com'],
    ['más de tres asteriscos', 'j****@d****.com'],
    ['otro carácter de máscara', 'j•••@d•••.com'],
    ['dominio visible tras un subdominio', 'j***@m***.empresa.com'],
    ['dos etiquetas', 'a***@e***.com.mx'],
    ['sin última etiqueta', 'j***@d***'],
    ['última etiqueta vacía', 'j***@d***.'],
    ['una etiqueta vacía en medio', 'j***@d***..com'],
    ['última etiqueta enmascarada', 'j***@d***.c**'],
    ['última etiqueta de una letra', 'j***@d***.c'],
    ['última etiqueta de 64 letras', `j***@d***.${'a'.repeat(64)}`],
    ['última etiqueta con cifras y guiones', 'j***@d***.xn--p1ai'],
    ['espacio al final', 'j***@d***.com '],
    ['dirección completa junto a la máscara', 'j***@d***.com juan.perez@empresa.com'],
    ['con nombre', 'Juan Pérez <j***@d***.com>'],
    ['varias líneas', 'j***@d***.com\njuan.perez@empresa.com'],
    ['teléfono', '+525512345678'],
    ['vacío', ''],
  ])('%s → null, sin que el valor llegue a nadie', async (_label, recipient) => {
    expect(isMaskedRecipient(recipient)).toBe(false);
    const unmasked = { ...MESSAGE, recipient };
    await expect(setup(mockJsonResponse(unmasked)).rest.getMessage('m')).resolves.toEqual({ ...MESSAGE, recipient: null });
    // En la lista solo se pierde ese destinatario, no la página.
    const { items } = await setup(mockJsonResponse(buildPage([MESSAGE, unmasked]))).rest.listMessages();
    expect(items).toEqual([MESSAGE, { ...MESSAGE, recipient: null }]);
  });

  it('null del servidor (no pudo enmascarar) es válido', async () => {
    const message = { ...MESSAGE, recipient: null };
    await expect(setup(mockJsonResponse(message)).rest.getMessage('m')).resolves.toEqual(message);
  });

  it('el error de forma no arrastra la dirección recibida', async () => {
    const { rest } = setup(mockJsonResponse({ ...without('status'), recipient: 'juan.perez@empresa.com' }));
    const error: unknown = await rest.getMessage('m').catch((reason: unknown) => reason);
    expect(error).toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(`${JSON.stringify(error)} ${String(error)}`).not.toContain('juan.perez');
    expect((error as Error).cause).toBeUndefined();
  });
});
