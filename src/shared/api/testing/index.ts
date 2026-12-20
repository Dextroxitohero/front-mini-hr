/**
 * Mocks tipados del contrato REST para pruebas (FE-01-005 y módulos). No importar desde código de
 * producción. No dependen de `Response`/`fetch` globales (jsdom en Jest no los expone).
 */
import type { FetchLike, FetchResponseLike } from '../client';
import type { ApiErrorCode, ApiErrorEnvelope, ErrorDetail, PageInfo, PaginatedResponse } from '../contract';
import { REQUEST_ID_HEADER } from '../request-id';

export const MOCK_REQUEST_ID = 'mock-request-id-0001';

export interface MockResponseInit {
  status?: number;
  headers?: Readonly<Record<string, string>>;
}

/** Respuesta mínima compatible con el cliente. `body` se envía tal cual (texto crudo). */
export function mockRawResponse(body: string, init: MockResponseInit = {}): FetchResponseLike {
  const headers = new Map<string, string>();
  for (const [name, value] of Object.entries(init.headers ?? {})) {
    headers.set(name.toLowerCase(), value);
  }
  return {
    status: init.status ?? 200,
    headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
    text: () => Promise.resolve(body),
  };
}

/** Respuesta JSON con `Content-Type` y `X-Request-Id` (por defecto MOCK_REQUEST_ID). */
export function mockJsonResponse(body: unknown, init: MockResponseInit = {}): FetchResponseLike {
  return mockRawResponse(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      [REQUEST_ID_HEADER]: MOCK_REQUEST_ID,
      ...init.headers,
    },
  });
}

/** 204 sin cuerpo. */
export function mockNoContentResponse(init: Omit<MockResponseInit, 'status'> = {}): FetchResponseLike {
  return mockRawResponse('', { status: 204, headers: { [REQUEST_ID_HEADER]: MOCK_REQUEST_ID, ...init.headers } });
}

export interface ErrorEnvelopeInit {
  message?: string;
  details?: ErrorDetail[];
  requestId?: string;
}

/** Cuerpo de error conforme a §5. */
export function buildErrorEnvelope(code: ApiErrorCode, init: ErrorEnvelopeInit = {}): ApiErrorEnvelope {
  return {
    error: {
      code,
      message: init.message ?? `Mensaje de prueba para ${code}.`,
      ...(init.details ? { details: init.details } : {}),
      requestId: init.requestId ?? MOCK_REQUEST_ID,
    },
  };
}

/** Respuesta 4xx/5xx con envelope §5; la cabecera `X-Request-Id` coincide con el cuerpo. */
export function mockErrorResponse(
  status: number,
  code: ApiErrorCode,
  init: ErrorEnvelopeInit & { headers?: Readonly<Record<string, string>> } = {},
): FetchResponseLike {
  const envelope = buildErrorEnvelope(code, init);
  return mockJsonResponse(envelope, {
    status,
    headers: { [REQUEST_ID_HEADER]: envelope.error.requestId, ...init.headers },
  });
}

/** Lista paginada §6. `nextCursor` null ⇔ `hasMore` false. */
export function buildPage<T>(items: T[], init: { limit?: number; nextCursor?: string | null } = {}): PaginatedResponse<T> {
  const nextCursor = init.nextCursor ?? null;
  const page: PageInfo = { limit: init.limit ?? 20, nextCursor, hasMore: nextCursor !== null };
  return { items, page };
}

export interface RecordedCall {
  url: string;
  init: RequestInit;
  headers: Record<string, string>;
}

export interface FetchMock {
  fetch: FetchLike & jest.Mock;
  calls: RecordedCall[];
}

/**
 * `fetch` simulado que responde en orden con las respuestas dadas (o con un handler) y registra
 * URL, init y cabeceras de cada llamada. Usar con `createApiClient({ fetch })`.
 */
export function createFetchMock(
  ...responses: Array<FetchResponseLike | ((url: string, init: RequestInit) => Promise<FetchResponseLike>)>
): FetchMock {
  const calls: RecordedCall[] = [];
  let index = 0;
  const fetch = jest.fn((url: string, init: RequestInit) => {
    calls.push({ url, init, headers: { ...(init.headers as Record<string, string>) } });
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (next === undefined) {
      return Promise.reject(new Error('createFetchMock: sin respuestas configuradas'));
    }
    return typeof next === 'function' ? next(url, init) : Promise.resolve(next);
  });
  return { fetch: fetch as FetchLike & jest.Mock, calls };
}
