import { ApiError, isApiError } from '@/shared/api';
import { createQueryClient, MAX_RETRY_AFTER_MS, QUERY_GC_TIME_MS, QUERY_STALE_TIME_MS } from '@/shared/api/query';
import { createTestApi, createTestQueryClient } from '@/shared/api/query/testing';
import { mockErrorResponse, mockJsonResponse, mockRawResponse } from '@/shared/api/testing';

async function settle<T>(promise: Promise<T>): Promise<{ value?: T; error?: unknown }> {
  return promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
}

describe('createQueryClient — defaults', () => {
  it('documenta caché, revalidación y mutaciones sin reintento', () => {
    const client = createQueryClient();
    const { queries, mutations } = client.getDefaultOptions();
    expect(queries).toMatchObject({
      staleTime: QUERY_STALE_TIME_MS,
      gcTime: QUERY_GC_TIME_MS,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    });
    expect(typeof queries?.retry).toBe('function');
    expect(mutations?.retry).toBe(false);
  });

  it('cada llamada crea un cliente nuevo (sin singleton compartido)', () => {
    expect(createQueryClient()).not.toBe(createQueryClient());
  });

  it('createTestQueryClient desactiva reintentos y usa gcTime 0', () => {
    const { queries, mutations } = createTestQueryClient().getDefaultOptions();
    expect(queries).toMatchObject({ retry: false, gcTime: 0 });
    expect(mutations).toMatchObject({ retry: false });
  });
});

describe('createQueryClient — reintentos reales con el cliente REST (fake timers, sin red)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('404 no se reintenta', async () => {
    const { api, fetch } = createTestApi(mockErrorResponse(404, 'NOT_FOUND'));
    const client = createQueryClient({ notifyError: jest.fn() });
    const result = await settle(client.fetchQuery({ queryKey: ['x'], queryFn: () => api.get('/x') }));
    expect(isApiError(result.error) && result.error.code).toBe('NOT_FOUND');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('503 se reintenta con backoff y luego tiene éxito', async () => {
    const { api, fetch } = createTestApi(
      mockErrorResponse(503, 'SERVICE_UNAVAILABLE'),
      mockErrorResponse(503, 'SERVICE_UNAVAILABLE'),
      mockJsonResponse({ ok: true }),
    );
    const client = createQueryClient();
    const pending = settle(client.fetchQuery({ queryKey: ['x'], queryFn: async () => (await api.get('/x')).data }));
    await jest.advanceTimersByTimeAsync(999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(2000);
    expect((await pending).value).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('NETWORK_ERROR se reintenta y se rinde tras 3 reintentos', async () => {
    const { api, fetch } = createTestApi(() => Promise.reject(new TypeError('Failed to fetch')));
    const client = createQueryClient();
    const pending = settle(client.fetchQuery({ queryKey: ['x'], queryFn: () => api.get('/x') }));
    await jest.advanceTimersByTimeAsync(1000 + 2000 + 4000);
    const { error } = await pending;
    expect(isApiError(error) && error.code).toBe('NETWORK_ERROR');
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('500 sin envelope no se reintenta ni expone el cuerpo', async () => {
    const { api, fetch } = createTestApi(mockRawResponse('<pre>stack at /srv</pre>', { status: 500 }));
    const client = createQueryClient();
    const { error } = await settle(client.fetchQuery({ queryKey: ['x'], queryFn: () => api.get('/x') }));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((error as ApiError).message).not.toContain('stack');
  });

  it('429 espera exactamente Retry-After antes de reintentar', async () => {
    const { api, fetch } = createTestApi(
      mockErrorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '5' } }),
      mockJsonResponse({ ok: true }),
    );
    const client = createQueryClient();
    const pending = settle(client.fetchQuery({ queryKey: ['x'], queryFn: async () => (await api.get('/x')).data }));
    await jest.advanceTimersByTimeAsync(4999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect((await pending).value).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('429 con Retry-After por encima del tope no se reintenta', async () => {
    const seconds = String(MAX_RETRY_AFTER_MS / 1000 + 90);
    const { api, fetch } = createTestApi(mockErrorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': seconds } }));
    const client = createQueryClient();
    const { error } = await settle(client.fetchQuery({ queryKey: ['x'], queryFn: () => api.get('/x') }));
    expect(isApiError(error) && error.retryAfterSeconds).toBe(Number(seconds));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('mutación con 503 no se reintenta (no idempotente)', async () => {
    const { api, fetch } = createTestApi(mockErrorResponse(503, 'SERVICE_UNAVAILABLE'), mockJsonResponse({ ok: true }));
    const client = createQueryClient({ notifyError: jest.fn() });
    const mutation = client.getMutationCache().build(client, { mutationFn: () => api.post('/x', { a: 1 }) });
    const pending = settle(mutation.execute(undefined));
    await jest.advanceTimersByTimeAsync(60_000);
    expect(isApiError((await pending).error)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('createQueryClient — onError global', () => {
  function runMutation(client: ReturnType<typeof createQueryClient>, mutationFn: () => Promise<unknown>, meta?: object) {
    const mutation = client.getMutationCache().build(client, { mutationFn, mutationKey: ['users', 'create'], ...(meta ? { meta } : {}) });
    return settle(mutation.execute(undefined));
  }

  it('normaliza errores que no son ApiError antes de llamar a onError', async () => {
    const onError = jest.fn();
    const client = createTestQueryClient({ onError });
    await settle(client.fetchQuery({ queryKey: ['boom'], queryFn: () => Promise.reject(new Error('SELECT * FROM secret')) }));
    expect(onError).toHaveBeenCalledTimes(1);
    const [error, source] = onError.mock.calls[0] as [ApiError, unknown];
    expect(isApiError(error)).toBe(true);
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).not.toContain('SELECT');
    expect(source).toEqual({ type: 'query', queryKey: ['boom'] });
  });

  it('401 en query dispara onUnauthenticated una vez y no muestra toast', async () => {
    const onUnauthenticated = jest.fn();
    const notifyError = jest.fn();
    const { api } = createTestApi(mockErrorResponse(401, 'UNAUTHENTICATED', { requestId: 'folio-401' }));
    const client = createTestQueryClient({ onUnauthenticated, notifyError });
    await settle(client.fetchQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), meta: { errorToast: 'Error' } }));
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
    expect(onUnauthenticated).toHaveBeenCalledWith(expect.objectContaining({ status: 401, requestId: 'folio-401' }), {
      type: 'query',
      queryKey: ['me'],
    });
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('401 en mutación dispara onUnauthenticated con el mutationKey', async () => {
    const onUnauthenticated = jest.fn();
    const { api } = createTestApi(mockRawResponse('', { status: 401 }));
    const client = createTestQueryClient({ onUnauthenticated });
    await runMutation(client, () => api.post('/users', {}));
    expect(onUnauthenticated).toHaveBeenCalledWith(expect.objectContaining({ code: 'UNAUTHENTICATED' }), {
      type: 'mutation',
      mutationKey: ['users', 'create'],
    });
  });

  it('sin onUnauthenticated configurado un 401 no falla ni muestra toast', async () => {
    const notifyError = jest.fn();
    const client = createTestQueryClient({ notifyError });
    const { api } = createTestApi(mockErrorResponse(401, 'UNAUTHENTICATED'));
    const { error } = await runMutation(client, () => api.post('/users', {}));
    expect(isApiError(error)).toBe(true);
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('query sin meta.errorToast no muestra toast (la pantalla usa ErrorState)', async () => {
    const notifyError = jest.fn();
    const { api } = createTestApi(mockErrorResponse(503, 'SERVICE_UNAVAILABLE'));
    const client = createTestQueryClient({ notifyError });
    await settle(client.fetchQuery({ queryKey: ['x'], queryFn: () => api.get('/x') }));
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('query con meta.errorToast muestra toast con el folio', async () => {
    const notifyError = jest.fn();
    const { api } = createTestApi(mockErrorResponse(403, 'FORBIDDEN', { message: 'Sin permiso.', requestId: 'folio-403' }));
    const client = createTestQueryClient({ notifyError });
    await settle(client.fetchQuery({ queryKey: ['x'], queryFn: () => api.get('/x'), meta: { errorToast: 'No se pudo cargar' } }));
    expect(notifyError).toHaveBeenCalledWith('No se pudo cargar', { description: 'Sin permiso.', requestId: 'folio-403' });
  });

  it('mutación: toast por defecto con mensaje seguro y folio; nunca el cuerpo no conforme', async () => {
    const notifyError = jest.fn();
    const { api } = createTestApi(mockRawResponse('<h1>nginx 502</h1>', { status: 502, headers: { 'X-Request-Id': 'folio-502' } }));
    const client = createTestQueryClient({ notifyError });
    await runMutation(client, () => api.post('/users', {}));
    expect(notifyError).toHaveBeenCalledTimes(1);
    const [title, opts] = notifyError.mock.calls[0] as [string, { description: string; requestId: string }];
    expect(title).toBe('No se pudo completar la operación');
    expect(opts.requestId).toBe('folio-502');
    expect(opts.description).not.toContain('nginx');
  });

  it('mutación: meta.errorToast personaliza el título y false lo desactiva', async () => {
    const notifyError = jest.fn();
    const client = createTestQueryClient({ notifyError });
    const fail = () => Promise.reject(new ApiError({ status: 409, code: 'CONFLICT', message: 'Ya existe.', requestId: 'f', requestIdSource: 'body', clientRequestId: 'f' }));
    await runMutation(client, fail, { errorToast: 'No se pudo crear' });
    await runMutation(client, fail, { errorToast: false });
    expect(notifyError).toHaveBeenCalledTimes(1);
    expect(notifyError).toHaveBeenCalledWith('No se pudo crear', { description: 'Ya existe.', requestId: 'f' });
  });

  it('ABORTED no muestra toast', async () => {
    const notifyError = jest.fn();
    const client = createTestQueryClient({ notifyError });
    const aborted = new ApiError({ status: 0, code: 'ABORTED', message: 'x', requestId: 'a', requestIdSource: 'client', clientRequestId: 'a', isClientError: true });
    await runMutation(client, () => Promise.reject(aborted));
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('por defecto los toasts usan notify.error (FE-01-013)', async () => {
    const toast = await import('@/shared/ui/toast');
    const spy = jest.spyOn(toast.notify, 'error').mockReturnValue('id');
    const client = createQueryClient();
    const mutation = client.getMutationCache().build(client, {
      mutationFn: () => Promise.reject(new ApiError({ status: 422, code: 'BUSINESS_RULE_VIOLATION', message: 'Regla.', requestId: 'f-422', requestIdSource: 'body', clientRequestId: 'f' })),
    });
    await settle(mutation.execute(undefined));
    expect(spy).toHaveBeenCalledWith('No se pudo completar la operación', { description: 'Regla.', requestId: 'f-422' });
  });
});
