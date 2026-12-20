import type { ApiErrorCode, ErrorDetail } from './contract';
import { isValidRequestId } from './request-id';

/**
 * Códigos generados por el CLIENTE cuando no hay respuesta HTTP utilizable. No son códigos del
 * servidor ni forman parte de contracts/API.md §5; nunca los envía el Gateway.
 * - `NETWORK_ERROR`: fetch falló (sin conexión, DNS, CORS, CSP, redirección bloqueada).
 * - `TIMEOUT`: se agotó `timeoutMs` del cliente.
 * - `ABORTED`: el llamador canceló con su `AbortSignal`.
 * - `INVALID_RESPONSE`: respuesta 2xx con cuerpo no JSON o con forma inesperada.
 */
export const CLIENT_ERROR_CODES = ['NETWORK_ERROR', 'TIMEOUT', 'ABORTED', 'INVALID_RESPONSE'] as const;
export type ClientErrorCode = (typeof CLIENT_ERROR_CODES)[number];

/** De dónde salió `ApiError.requestId`. */
export type RequestIdSource = 'body' | 'header' | 'client';

export interface ApiErrorInit {
  /** Estado HTTP; `0` si no hubo respuesta (errores de cliente de red/timeout/abort). */
  status: number;
  code: ApiErrorCode | ClientErrorCode;
  message: string;
  details?: ErrorDetail[];
  requestId: string;
  requestIdSource: RequestIdSource;
  /** `X-Request-Id` que envió este cliente (siempre presente). */
  clientRequestId: string;
  /** `true` si el código lo generó el cliente (ver CLIENT_ERROR_CODES). */
  isClientError?: boolean;
  /** `false` si el cuerpo de error no cumplía el envelope §5 (HTML, vacío, JSON inválido...). */
  conformant?: boolean;
  /** Segundos de `Retry-After` (429/503), si la cabecera vino y es interpretable. */
  retryAfterSeconds?: number;
  cause?: unknown;
}

/** Error normalizado de toda llamada del cliente REST. Compatible con `ErrorState`/`DataTable`. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | ClientErrorCode;
  readonly details: ErrorDetail[];
  /** Folio para soporte: cuerpo → cabecera `X-Request-Id` → id enviado por el cliente. */
  readonly requestId: string;
  readonly requestIdSource: RequestIdSource;
  readonly clientRequestId: string;
  readonly isClientError: boolean;
  readonly conformant: boolean;
  readonly retryAfterSeconds?: number;

  constructor(init: ApiErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? [];
    this.requestId = init.requestId;
    this.requestIdSource = init.requestIdSource;
    this.clientRequestId = init.clientRequestId;
    this.isClientError = init.isClientError ?? false;
    this.conformant = init.conformant ?? true;
    if (init.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = init.retryAfterSeconds;
    }
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** Mensajes genéricos y seguros; nunca se usa el cuerpo crudo de la respuesta. */
const SAFE_MESSAGES: Record<string, string> = {
  BAD_REQUEST: 'La solicitud no es válida.',
  VALIDATION_FAILED: 'La solicitud contiene campos inválidos.',
  UNAUTHENTICATED: 'Tu sesión no es válida. Inicia sesión de nuevo.',
  FORBIDDEN: 'No tienes permiso para realizar esta acción.',
  NOT_FOUND: 'No encontramos lo que buscas.',
  CONFLICT: 'La operación entra en conflicto con el estado actual.',
  PAYLOAD_TOO_LARGE: 'La solicitud es demasiado grande.',
  UNSUPPORTED_MEDIA_TYPE: 'El formato de la solicitud no es compatible.',
  BUSINESS_RULE_VIOLATION: 'La operación no cumple una regla del negocio.',
  RATE_LIMITED: 'Demasiadas solicitudes. Intenta de nuevo en unos momentos.',
  INTERNAL_ERROR: 'Ocurrió un error inesperado. Intenta de nuevo en unos momentos.',
  UPSTREAM_ERROR: 'El servicio no respondió correctamente. Intenta de nuevo en unos momentos.',
  SERVICE_UNAVAILABLE: 'El servicio no está disponible. Intenta de nuevo en unos momentos.',
  NETWORK_ERROR: 'No pudimos conectar con el servidor. Revisa tu conexión.',
  TIMEOUT: 'El servidor tardó demasiado en responder.',
  ABORTED: 'La solicitud se canceló.',
  INVALID_RESPONSE: 'Recibimos una respuesta inesperada del servidor.',
};

export function safeMessageFor(code: string): string {
  return SAFE_MESSAGES[code] ?? SAFE_MESSAGES.INTERNAL_ERROR!;
}

/**
 * Código seguro para un estado 4xx/5xx cuyo cuerpo no cumple el envelope (§5). El estado HTTP
 * manda; lo que no tenga correspondencia directa cae en BAD_REQUEST (4xx) o INTERNAL_ERROR (5xx).
 */
export function fallbackCodeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHENTICATED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 415:
      return 'UNSUPPORTED_MEDIA_TYPE';
    case 422:
      return 'BUSINESS_RULE_VIOLATION';
    case 429:
      return 'RATE_LIMITED';
    case 502:
    case 504:
      return 'UPSTREAM_ERROR';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST';
  }
}

/**
 * `Retry-After` en segundos (entero ≥ 0) o fecha HTTP. Devuelve undefined si falta o no se entiende.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | undefined {
  if (value === null) {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  // Solo fechas HTTP (IMF-fixdate, p. ej. "Sun, 20 Dec 2026 12:00:00 GMT"); "-5" no es una fecha.
  const date = /^[A-Za-z]{3}, /.test(trimmed) ? Date.parse(trimmed) : Number.NaN;
  if (Number.isNaN(date)) {
    return undefined;
  }
  return Math.max(0, Math.ceil((date - now) / 1000));
}

const ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface ParsedErrorEnvelope {
  code: ApiErrorCode;
  message: string;
  details: ErrorDetail[];
  requestId?: string;
}

/**
 * Valida un cuerpo de error contra el envelope §5. Devuelve undefined si no es conforme. Ignora
 * campos desconocidos y descarta `details` que no sean objetos.
 */
export function parseErrorEnvelope(body: unknown): ParsedErrorEnvelope | undefined {
  if (!isRecord(body) || !isRecord(body.error)) {
    return undefined;
  }
  const { code, message, details, requestId } = body.error;
  if (typeof code !== 'string' || !ERROR_CODE_PATTERN.test(code)) {
    return undefined;
  }
  if (typeof message !== 'string' || message.trim().length === 0) {
    return undefined;
  }
  const parsed: ParsedErrorEnvelope = {
    code,
    message,
    details: Array.isArray(details) ? details.filter(isRecord).map((d) => ({ ...d }) as ErrorDetail) : [],
  };
  if (isValidRequestId(requestId)) {
    parsed.requestId = requestId;
  }
  return parsed;
}
