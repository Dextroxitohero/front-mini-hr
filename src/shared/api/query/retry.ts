import { isApiError } from '../errors';

/**
 * Política de reintentos de queries basada en `ApiError` (FE-01-007, contracts/API.md §5).
 *
 * Reintentables (fallos transitorios):
 * - `NETWORK_ERROR` y `TIMEOUT` (códigos del cliente, sin respuesta HTTP).
 * - HTTP 502, 503, 504 (Gateway/dependencia caída) y 429 (`RATE_LIMITED`).
 *
 * No reintentables: cualquier otro 4xx (400/401/403/404/409/413/415/422…), 500 (`INTERNAL_ERROR`,
 * error no controlado: reintentar no suele ayudar y multiplica carga), `ABORTED`, `INVALID_RESPONSE`
 * y cualquier error que no sea `ApiError` (error de programación).
 *
 * `Retry-After` (429/503): se espera exactamente lo que pide el servidor. Si pide más de
 * `MAX_RETRY_AFTER_MS`, no se reintenta (reintentar antes violaría la cabecera) y el error llega a la UI.
 */
export const MAX_QUERY_RETRIES = 3;
export const RETRY_BASE_DELAY_MS = 1_000;
export const RETRY_MAX_DELAY_MS = 10_000;
export const MAX_RETRY_AFTER_MS = 30_000;

const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const RETRYABLE_CLIENT_CODES = new Set(['NETWORK_ERROR', 'TIMEOUT']);

function retryAfterMs(error: unknown): number | undefined {
  if (!isApiError(error) || error.retryAfterSeconds === undefined) {
    return undefined;
  }
  return error.retryAfterSeconds * 1000;
}

/** ¿El error es transitorio según su familia? (no considera el número de intentos). */
export function isRetryableError(error: unknown): boolean {
  if (!isApiError(error)) {
    return false;
  }
  if (error.isClientError) {
    return RETRYABLE_CLIENT_CODES.has(error.code);
  }
  return RETRYABLE_STATUS.has(error.status);
}

/** `retry` de TanStack Query: `failureCount` = fallos previos (0 en el primer fallo). */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_QUERY_RETRIES || !isRetryableError(error)) {
    return false;
  }
  const wait = retryAfterMs(error);
  return wait === undefined || wait <= MAX_RETRY_AFTER_MS;
}

/** `retryDelay`: `Retry-After` si existe (acotado); si no, backoff exponencial 1 s, 2 s, 4 s… ≤ 10 s. */
export function queryRetryDelay(failureCount: number, error: unknown): number {
  const wait = retryAfterMs(error);
  if (wait !== undefined) {
    return Math.min(wait, MAX_RETRY_AFTER_MS);
  }
  return Math.min(RETRY_BASE_DELAY_MS * 2 ** failureCount, RETRY_MAX_DELAY_MS);
}
