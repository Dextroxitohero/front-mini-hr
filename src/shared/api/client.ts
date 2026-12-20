import { getPublicConfig } from '@/shared/config';
import type { PaginatedResponse, PaginationParams } from './contract';
import {
  ApiError,
  type ClientErrorCode,
  fallbackCodeForStatus,
  parseErrorEnvelope,
  parseRetryAfter,
  type RequestIdSource,
  safeMessageFor,
} from './errors';
import { REQUEST_ID_HEADER, generateRequestId, isValidRequestId } from './request-id';
import { buildApiUrl, type QueryParams } from './url';

/** Subconjunto de `Response` que usa el cliente (permite mocks sin `Response` global en Jest). */
export interface FetchResponseLike {
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<FetchResponseLike>;

/**
 * Proveedor opcional de cabeceras de sesión. Auth está pendiente de ADR-004: no hay implementación
 * real; FE-02 lo conectará cuando se defina el mecanismo. No puede sobrescribir las cabeceras que
 * gestiona el cliente (`Accept`, `Content-Type`, `X-Request-Id`).
 */
export type SessionHeadersProvider = () =>
  | Readonly<Record<string, string>>
  | undefined
  | Promise<Readonly<Record<string, string>> | undefined>;

export interface ApiClientOptions {
  /** URL del Gateway sin `/api/v1`. Default: `getPublicConfig().apiBaseUrl` (FE-01-010). */
  baseUrl?: string | (() => string);
  /** Implementación de fetch. Default: `globalThis.fetch` resuelto en cada llamada. */
  fetch?: FetchLike;
  getSessionHeaders?: SessionHeadersProvider;
  /**
   * Default `'same-origin'`: el navegador no envía cookies al Gateway si está en otro origen.
   * Se cambiará solo cuando ADR-004 defina el mecanismo de sesión.
   */
  credentials?: RequestCredentials;
  /** Timeout por petición en ms (default 30 000). `0` lo desactiva. */
  timeoutMs?: number;
  /** Generador del `X-Request-Id` (inyectable para pruebas). */
  generateRequestId?: () => string;
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  query?: QueryParams;
  /** Cuerpo JSON. Si es undefined no se envía cuerpo ni `Content-Type`. */
  body?: unknown;
  signal?: AbortSignal;
  /** Cabeceras adicionales; no pueden sobrescribir las gestionadas por el cliente. */
  headers?: Readonly<Record<string, string>>;
  timeoutMs?: number;
}

export interface ApiResponse<T> {
  data: T;
  status: number;
  /** `X-Request-Id` de la respuesta (o el enviado si la respuesta no lo trae válido). */
  requestId: string;
  requestIdSource: Exclude<RequestIdSource, 'body'>;
  clientRequestId: string;
}

export interface ApiClient {
  request<T>(method: HttpMethod, path: string, options?: RequestOptions): Promise<ApiResponse<T>>;
  get<T>(path: string, options?: Omit<RequestOptions, 'body'>): Promise<ApiResponse<T>>;
  post<T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>): Promise<ApiResponse<T>>;
  put<T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>): Promise<ApiResponse<T>>;
  patch<T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>): Promise<ApiResponse<T>>;
  delete<T = void>(path: string, options?: Omit<RequestOptions, 'body'>): Promise<ApiResponse<T>>;
  /** GET de lista paginada (§6): agrega `limit`/`cursor`/`sort` y valida la forma `items` + `page`. */
  getPage<T, SortField extends string = string>(
    path: string,
    pagination?: PaginationParams<SortField>,
    options?: Omit<RequestOptions, 'body'>,
  ): Promise<ApiResponse<PaginatedResponse<T>>>;
}

export const DEFAULT_TIMEOUT_MS = 30_000;
const MANAGED_HEADERS = new Set(['accept', 'content-type', REQUEST_ID_HEADER.toLowerCase()]);

function mergeExtraHeaders(target: Record<string, string>, extra: Readonly<Record<string, string>> | undefined): void {
  if (!extra) {
    return;
  }
  for (const [name, value] of Object.entries(extra)) {
    if (!MANAGED_HEADERS.has(name.toLowerCase())) {
      target[name] = value;
    }
  }
}

function isJsonContentType(value: string | null): boolean {
  if (!value) {
    return false;
  }
  const mediaType = value.split(';')[0]!.trim().toLowerCase();
  return mediaType === 'application/json' || mediaType.endsWith('+json');
}

function tryParseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

function isPaginated(value: unknown): value is PaginatedResponse<unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { items, page } = value as Record<string, unknown>;
  if (!Array.isArray(items) || typeof page !== 'object' || page === null) {
    return false;
  }
  const { limit, nextCursor, hasMore } = page as Record<string, unknown>;
  return (
    typeof limit === 'number' &&
    typeof hasMore === 'boolean' &&
    (typeof nextCursor === 'string' || nextCursor === null)
  );
}

interface AbortScope {
  signal: AbortSignal;
  timedOut(): boolean;
  dispose(): void;
}

/** Combina la señal del llamador con el timeout (sin AbortSignal.any, que no todos exponen). */
function createAbortScope(external: AbortSignal | undefined, timeoutMs: number): AbortScope {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onExternalAbort = () => controller.abort(external?.reason);

  if (external) {
    if (external.aborted) {
      controller.abort(external.reason);
    } else {
      external.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      external?.removeEventListener('abort', onExternalAbort);
    },
  };
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const resolveBaseUrl = (): string => {
    const { baseUrl } = options;
    if (typeof baseUrl === 'function') return baseUrl();
    return baseUrl ?? getPublicConfig().apiBaseUrl;
  };
  const resolveFetch = (): FetchLike => options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const newRequestId = (): string => {
    const candidate = (options.generateRequestId ?? generateRequestId)();
    return isValidRequestId(candidate) ? candidate : generateRequestId();
  };

  async function request<T>(method: HttpMethod, path: string, opts: RequestOptions = {}): Promise<ApiResponse<T>> {
    // Lanza UnsafeApiPathError (error de programación) antes de tocar la red.
    const url = buildApiUrl(resolveBaseUrl(), path, opts.query);
    const clientRequestId = newRequestId();

    const clientError = (code: ClientErrorCode, cause: unknown, status = 0): ApiError =>
      new ApiError({
        status,
        code,
        message: safeMessageFor(code),
        requestId: clientRequestId,
        requestIdSource: 'client',
        clientRequestId,
        isClientError: true,
        cause,
      });

    const headers: Record<string, string> = {};
    mergeExtraHeaders(headers, await options.getSessionHeaders?.());
    mergeExtraHeaders(headers, opts.headers);
    headers.Accept = 'application/json';
    headers[REQUEST_ID_HEADER] = clientRequestId;
    const hasBody = opts.body !== undefined;
    if (hasBody) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
    }

    const scope = createAbortScope(opts.signal, opts.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const init: RequestInit = {
      method,
      headers,
      credentials: options.credentials ?? 'same-origin',
      // La API no redirige: una redirección (posible open redirect) se trata como fallo de red.
      redirect: 'error',
      signal: scope.signal,
    };
    if (hasBody) {
      init.body = JSON.stringify(opts.body);
    }

    let response: FetchResponseLike;
    let text: string;
    try {
      if (scope.signal.aborted) {
        throw scope.signal.reason ?? new Error('aborted');
      }
      response = await resolveFetch()(url, init);
      text = await response.text();
    } catch (cause) {
      if (scope.timedOut()) throw clientError('TIMEOUT', cause);
      if (opts.signal?.aborted) throw clientError('ABORTED', cause);
      throw clientError('NETWORK_ERROR', cause);
    } finally {
      scope.dispose();
    }

    const headerRequestId = response.headers.get(REQUEST_ID_HEADER);
    const validHeaderId = isValidRequestId(headerRequestId) ? headerRequestId : undefined;
    const { status } = response;

    if (status >= 400) {
      const parsedJson = text.length > 0 ? tryParseJson(text) : { ok: false as const };
      const envelope = parsedJson.ok ? parseErrorEnvelope(parsedJson.value) : undefined;
      const code = envelope?.code ?? fallbackCodeForStatus(status);
      let requestId = clientRequestId;
      let requestIdSource: RequestIdSource = 'client';
      if (envelope?.requestId) {
        requestId = envelope.requestId;
        requestIdSource = 'body';
      } else if (validHeaderId) {
        requestId = validHeaderId;
        requestIdSource = 'header';
      }
      const retryAfterSeconds = parseRetryAfter(response.headers.get('Retry-After'));
      throw new ApiError({
        status,
        code,
        message: envelope?.message ?? safeMessageFor(code),
        details: envelope?.details ?? [],
        requestId,
        requestIdSource,
        clientRequestId,
        conformant: envelope !== undefined,
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      });
    }

    let data: unknown = undefined;
    if (status !== 204 && status !== 205 && text.length > 0) {
      const parsed = isJsonContentType(response.headers.get('Content-Type')) ? tryParseJson(text) : { ok: false as const };
      if (!parsed.ok) {
        throw clientError('INVALID_RESPONSE', undefined, status);
      }
      data = parsed.value;
    }

    return {
      data: data as T,
      status,
      requestId: validHeaderId ?? clientRequestId,
      requestIdSource: validHeaderId ? 'header' : 'client',
      clientRequestId,
    };
  }

  return {
    request,
    get: (path, opts) => request('GET', path, opts),
    post: (path, body, opts) => request('POST', path, { ...opts, body }),
    put: (path, body, opts) => request('PUT', path, { ...opts, body }),
    patch: (path, body, opts) => request('PATCH', path, { ...opts, body }),
    delete: (path, opts) => request('DELETE', path, opts),
    async getPage<T, SortField extends string = string>(
      path: string,
      pagination: PaginationParams<SortField> = {},
      opts: Omit<RequestOptions, 'body'> = {},
    ) {
      const response = await request<unknown>('GET', path, {
        ...opts,
        query: { ...opts.query, limit: pagination.limit, cursor: pagination.cursor, sort: pagination.sort },
      });
      if (!isPaginated(response.data)) {
        throw new ApiError({
          status: response.status,
          code: 'INVALID_RESPONSE',
          message: safeMessageFor('INVALID_RESPONSE'),
          requestId: response.requestId,
          requestIdSource: response.requestIdSource,
          clientRequestId: response.clientRequestId,
          isClientError: true,
        });
      }
      return response as ApiResponse<PaginatedResponse<T>>;
    },
  };
}

/** Cliente por defecto: Gateway de la config pública (resuelta en la primera petición). */
export const apiClient: ApiClient = createApiClient();
