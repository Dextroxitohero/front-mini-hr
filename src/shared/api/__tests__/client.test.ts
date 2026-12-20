import { ApiError, createApiClient, apiClient, type FetchLike } from '@/shared/api';
import {
  MOCK_REQUEST_ID,
  buildPage,
  createFetchMock,
  mockErrorResponse,
  mockJsonResponse,
  mockNoContentResponse,
  mockRawResponse,
} from '@/shared/api/testing';

const BASE = 'https://gateway.example.test';
const SENT_ID = 'client-generated-id-1';

function setup(...responses: Parameters<typeof createFetchMock>) {
  const mock = createFetchMock(...responses);
  const client = createApiClient({ baseUrl: BASE, fetch: mock.fetch, generateRequestId: () => SENT_ID });
  return { ...mock, client };
}

async function captureError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('se esperaba un ApiError');
}

describe('createApiClient — peticiones', () => {
  it('construye la URL con /api/v1, envía Accept y X-Request-Id y no envía Content-Type sin cuerpo', async () => {
    const { client, calls } = setup(mockJsonResponse({ id: 'u1', name: 'Ana', unknownField: true }));

    const res = await client.get<{ id: string; name: string }>('/users/u1', { query: { expand: ['a', 'b'], x: null } });

    expect(calls[0]!.url).toBe(`${BASE}/api/v1/users/u1?expand=a&expand=b`);
    expect(calls[0]!.init.method).toBe('GET');
    expect(calls[0]!.headers).toEqual({ Accept: 'application/json', 'X-Request-Id': SENT_ID });
    expect(calls[0]!.init.body).toBeUndefined();
    expect(calls[0]!.init.credentials).toBe('same-origin');
    expect(calls[0]!.init.redirect).toBe('error');
    expect(res.data).toEqual({ id: 'u1', name: 'Ana', unknownField: true });
    expect(res.status).toBe(200);
    expect(res.requestId).toBe(MOCK_REQUEST_ID);
    expect(res.requestIdSource).toBe('header');
    expect(res.clientRequestId).toBe(SENT_ID);
  });

  it('serializa el cuerpo JSON y añade Content-Type solo cuando hay cuerpo', async () => {
    const { client, calls } = setup(mockJsonResponse({ ok: true }, { status: 201 }));

    await client.post('/invitations', { email: 'a@b.test' });

    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.body).toBe('{"email":"a@b.test"}');
    expect(calls[0]!.headers['Content-Type']).toBe('application/json; charset=utf-8');
  });

  it('soporta PUT, PATCH y DELETE con 204 sin cuerpo', async () => {
    const { client, calls } = setup(
      mockJsonResponse({ v: 1 }),
      mockJsonResponse({ v: 2 }),
      mockNoContentResponse(),
    );

    expect((await client.put('/roles/r1', { name: 'x' })).data).toEqual({ v: 1 });
    expect((await client.patch('/roles/r1', { name: 'y' })).data).toEqual({ v: 2 });
    const del = await client.delete('/roles/r1');

    expect(calls.map((c) => c.init.method)).toEqual(['PUT', 'PATCH', 'DELETE']);
    expect(del.status).toBe(204);
    expect(del.data).toBeUndefined();
  });

  it('usa el id enviado si la respuesta no trae un X-Request-Id válido', async () => {
    const { client } = setup(
      mockRawResponse('{"a":1}', { headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'bad id!' } }),
    );
    const res = await client.get('/me');
    expect(res.requestId).toBe(SENT_ID);
    expect(res.requestIdSource).toBe('client');
  });

  it('genera un UUID válido por petición si no se inyecta generador', async () => {
    const mock = createFetchMock(mockJsonResponse({}));
    const client = createApiClient({ baseUrl: BASE, fetch: mock.fetch });
    await client.get('/me');
    await client.get('/me');
    const [a, b] = mock.calls.map((c) => c.headers['X-Request-Id']);
    expect(a).toMatch(/^[A-Za-z0-9._-]{1,128}$/);
    expect(a).not.toBe(b);
  });

  it('descarta un generador que produce ids fuera de formato', async () => {
    const mock = createFetchMock(mockJsonResponse({}));
    const client = createApiClient({ baseUrl: BASE, fetch: mock.fetch, generateRequestId: () => 'no válido' });
    await client.get('/me');
    expect(mock.calls[0]!.headers['X-Request-Id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('agrega cabeceras de sesión del hook y del llamador sin permitir sobrescribir las gestionadas', async () => {
    const mock = createFetchMock(mockJsonResponse({}));
    const client = createApiClient({
      baseUrl: () => BASE,
      fetch: mock.fetch,
      generateRequestId: () => SENT_ID,
      getSessionHeaders: async () => ({ 'X-Session-Hint': 's1', accept: 'text/html' }),
    });

    await client.get('/me', { headers: { 'X-Custom': 'c', 'x-request-id': 'spoof', 'Content-Type': 'text/plain' } });

    expect(mock.calls[0]!.headers).toEqual({
      'X-Session-Hint': 's1',
      'X-Custom': 'c',
      Accept: 'application/json',
      'X-Request-Id': SENT_ID,
    });
  });

  it('permite configurar credentials explícitamente', async () => {
    const mock = createFetchMock(mockJsonResponse({}));
    const client = createApiClient({ baseUrl: BASE, fetch: mock.fetch, credentials: 'omit' });
    await client.get('/me');
    expect(mock.calls[0]!.init.credentials).toBe('omit');
  });

  it('usa la config pública (getPublicConfig) y fetch global por defecto', async () => {
    const mock = createFetchMock(mockJsonResponse({ ok: 1 }));
    const original = globalThis.fetch;
    globalThis.fetch = mock.fetch as unknown as typeof fetch;
    try {
      await apiClient.get('/me');
    } finally {
      globalThis.fetch = original;
    }
    expect(mock.calls[0]!.url).toBe('http://localhost:3000/api/v1/me');
  });

  it('respeta una ruta base en la URL del Gateway', async () => {
    const mock = createFetchMock(mockJsonResponse({}));
    const client = createApiClient({ baseUrl: 'https://host.test/gw/', fetch: mock.fetch });
    await client.get('/me');
    expect(mock.calls[0]!.url).toBe('https://host.test/gw/api/v1/me');
  });
});

describe('createApiClient — rechazo de paths inseguros (sin SSRF / open redirect)', () => {
  it.each([
    'https://evil.test/x',
    '//evil.test/x',
    'users',
    '/\\evil.test',
    '/users/../../health',
    '/users/%2e%2e/x',
    '/users?admin=1',
    '/users#x',
    '/api/v1/users',
    '/users\n',
    '',
    'javascript:alert(1)',
  ])('rechaza %j sin llamar a fetch', async (path) => {
    const { client, fetch } = setup(mockJsonResponse({}));
    await expect(client.get(path)).rejects.toMatchObject({ name: 'UnsafeApiPathError' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rechaza una URL base inválida', async () => {
    const mock = createFetchMock(mockJsonResponse({}));
    for (const baseUrl of ['not-a-url', 'ftp://h.test', 'https://u:p@h.test', 'https://h.test?x=1']) {
      const client = createApiClient({ baseUrl, fetch: mock.fetch });
      await expect(client.get('/me')).rejects.toMatchObject({ name: 'UnsafeApiPathError' });
    }
    expect(mock.fetch).not.toHaveBeenCalled();
  });
});

describe('createApiClient — errores normalizados', () => {
  it('400 VALIDATION_FAILED con details y requestId del cuerpo', async () => {
    const { client } = setup(
      mockErrorResponse(400, 'VALIDATION_FAILED', {
        message: 'La solicitud contiene campos inválidos.',
        details: [{ field: 'email', issue: 'invalid_format' }, 'basura' as never],
        requestId: 'body-req-id',
        headers: { 'X-Request-Id': 'header-req-id' },
      }),
    );
    const error = await captureError(client.post('/users', { email: 'x' }));
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      message: 'La solicitud contiene campos inválidos.',
      details: [{ field: 'email', issue: 'invalid_format' }],
      requestId: 'body-req-id',
      requestIdSource: 'body',
      clientRequestId: SENT_ID,
      isClientError: false,
      conformant: true,
    });
    expect(error.retryAfterSeconds).toBeUndefined();
  });

  it.each([
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [422, 'BUSINESS_RULE_VIOLATION'],
    [500, 'INTERNAL_ERROR'],
  ])('%i %s conserva code y message del envelope', async (status, code) => {
    const { client } = setup(mockErrorResponse(status, code, { message: 'Mensaje seguro.' }));
    const error = await captureError(client.get('/x'));
    expect(error).toMatchObject({ status, code, message: 'Mensaje seguro.', details: [], requestId: MOCK_REQUEST_ID });
  });

  it('acepta códigos de módulo desconocidos sin romper', async () => {
    const { client } = setup(mockErrorResponse(403, 'TENANT_SUSPENDED'));
    const error = await captureError(client.get('/x'));
    expect(error.code).toBe('TENANT_SUSPENDED');
    expect(error.conformant).toBe(true);
  });

  it('429 expone Retry-After en segundos', async () => {
    const { client } = setup(mockErrorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '30' } }));
    const error = await captureError(client.get('/x'));
    expect(error).toMatchObject({ status: 429, code: 'RATE_LIMITED', retryAfterSeconds: 30 });
  });

  it('503 expone Retry-After como fecha HTTP', async () => {
    const future = new Date(Date.now() + 120_000).toUTCString();
    const { client } = setup(mockErrorResponse(503, 'SERVICE_UNAVAILABLE', { headers: { 'Retry-After': future } }));
    const error = await captureError(client.get('/x'));
    expect(error.code).toBe('SERVICE_UNAVAILABLE');
    expect(error.retryAfterSeconds).toBeGreaterThan(100);
    expect(error.retryAfterSeconds).toBeLessThanOrEqual(120);
  });

  it('502 con cuerpo HTML → UPSTREAM_ERROR genérico, sin filtrar el cuerpo, requestId de la cabecera', async () => {
    const html = '<html><body>nginx stack trace /internal/path SELECT * FROM users</body></html>';
    const { client } = setup(
      mockRawResponse(html, { status: 502, headers: { 'Content-Type': 'text/html', 'X-Request-Id': 'gw-id' } }),
    );
    const error = await captureError(client.get('/x'));
    expect(error).toMatchObject({
      status: 502,
      code: 'UPSTREAM_ERROR',
      conformant: false,
      isClientError: false,
      requestId: 'gw-id',
      requestIdSource: 'header',
      details: [],
    });
    expect(error.message).not.toMatch(/nginx|SELECT|internal|html/i);
  });

  it('500 con JSON inválido → INTERNAL_ERROR genérico', async () => {
    const { client } = setup(
      mockRawResponse('{"error": {"code": "INTERNAL_', { status: 500, headers: { 'Content-Type': 'application/json' } }),
    );
    const error = await captureError(client.get('/x'));
    expect(error).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', conformant: false });
    expect(error.message).not.toContain('INTERNAL_');
    expect(error.requestId).toBe(SENT_ID);
    expect(error.requestIdSource).toBe('client');
  });

  it('cuerpo vacío o JSON sin forma de envelope → código según status', async () => {
    const { client } = setup(
      mockRawResponse('', { status: 404 }),
      mockJsonResponse({ message: 'raw' }, { status: 401 }),
      mockJsonResponse({ error: { code: 'lower_case', message: 'x' } }, { status: 504 }),
      mockJsonResponse({ error: { code: 'X', message: '' } }, { status: 418 }),
    );
    expect(await captureError(client.get('/a'))).toMatchObject({ code: 'NOT_FOUND', conformant: false });
    const e401 = await captureError(client.get('/a'));
    expect(e401).toMatchObject({ code: 'UNAUTHENTICATED', conformant: false });
    expect(e401.message).not.toBe('raw');
    expect(await captureError(client.get('/a'))).toMatchObject({ code: 'UPSTREAM_ERROR', conformant: false });
    expect(await captureError(client.get('/a'))).toMatchObject({ code: 'BAD_REQUEST', conformant: false });
  });

  it('red caída → NETWORK_ERROR de cliente con el id enviado', async () => {
    const { client } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    const error = await captureError(client.get('/x'));
    expect(error).toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
      isClientError: true,
      requestId: SENT_ID,
      requestIdSource: 'client',
    });
    expect(error.cause).toBeInstanceOf(TypeError);
  });

  it('fallo al leer el cuerpo → NETWORK_ERROR', async () => {
    const { client } = setup({
      status: 200,
      headers: { get: () => null },
      text: () => Promise.reject(new Error('stream reset')),
    });
    expect((await captureError(client.get('/x'))).code).toBe('NETWORK_ERROR');
  });

  function hangingFetch(): FetchLike {
    return (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
  }

  it('abort del llamador → ABORTED', async () => {
    const controller = new AbortController();
    const client = createApiClient({ baseUrl: BASE, fetch: hangingFetch() });
    const promise = client.get('/x', { signal: controller.signal });
    controller.abort();
    expect(await captureError(promise)).toMatchObject({ code: 'ABORTED', status: 0, isClientError: true });
  });

  it('señal ya abortada → ABORTED sin llamar a fetch', async () => {
    const { client, fetch } = setup(mockJsonResponse({}));
    const controller = new AbortController();
    controller.abort();
    expect((await captureError(client.get('/x', { signal: controller.signal }))).code).toBe('ABORTED');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('timeout del cliente → TIMEOUT', async () => {
    jest.useFakeTimers();
    try {
      const client = createApiClient({ baseUrl: BASE, fetch: hangingFetch(), timeoutMs: 1000 });
      const promise = captureError(client.get('/x'));
      await jest.advanceTimersByTimeAsync(1000);
      expect(await promise).toMatchObject({ code: 'TIMEOUT', isClientError: true });
    } finally {
      jest.useRealTimers();
    }
  });

  it('timeoutMs 0 desactiva el timeout', async () => {
    const setTimeoutSpy = jest.spyOn(globalThis, 'setTimeout');
    const { client } = setup(mockJsonResponse({}));
    await client.get('/x', { timeoutMs: 0 });
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });

  it('2xx con cuerpo no JSON → INVALID_RESPONSE con status', async () => {
    const { client } = setup(
      mockRawResponse('<!doctype html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
      mockRawResponse('{bad', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    expect(await captureError(client.get('/x'))).toMatchObject({ code: 'INVALID_RESPONSE', status: 200, isClientError: true });
    expect(await captureError(client.get('/x'))).toMatchObject({ code: 'INVALID_RESPONSE', status: 200 });
  });
});

describe('createApiClient — paginación tipada', () => {
  interface User {
    id: string;
  }

  it('envía limit/cursor/sort y devuelve PaginatedResponse<T>', async () => {
    const { client, calls } = setup(mockJsonResponse(buildPage<User>([{ id: 'u1' }], { limit: 1, nextCursor: 'c2' })));

    const res = await client.getPage<User, 'createdAt'>(
      '/users',
      { limit: 1, cursor: 'c1', sort: '-createdAt' },
      { query: { status: 'active' } },
    );

    expect(calls[0]!.url).toBe(`${BASE}/api/v1/users?status=active&limit=1&cursor=c1&sort=-createdAt`);
    expect(res.data.items[0]!.id).toBe('u1');
    expect(res.data.page).toEqual({ limit: 1, nextCursor: 'c2', hasMore: true });
  });

  it('última página: nextCursor null y sin parámetros vacíos', async () => {
    const { client, calls } = setup(mockJsonResponse(buildPage<User>([])));
    const res = await client.getPage<User>('/users');
    expect(calls[0]!.url).toBe(`${BASE}/api/v1/users`);
    expect(res.data.page).toEqual({ limit: 20, nextCursor: null, hasMore: false });
  });

  it.each([{ items: {} }, { items: [], page: { limit: '20', nextCursor: null, hasMore: false } }, null, []])(
    'forma inválida %j → INVALID_RESPONSE',
    async (body) => {
      const { client } = setup(mockJsonResponse(body));
      expect(await captureError(client.getPage('/users'))).toMatchObject({
        code: 'INVALID_RESPONSE',
        requestId: MOCK_REQUEST_ID,
      });
    },
  );
});
