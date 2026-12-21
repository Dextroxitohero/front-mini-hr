import { ApiError } from '@/shared/api';
import {
  MAX_QUERY_RETRIES,
  MAX_RETRY_AFTER_MS,
  RETRY_MAX_DELAY_MS,
  isRetryableError,
  queryRetryDelay,
  shouldRetryQuery,
} from '@/shared/api/query';

function serverError(status: number, code: string, retryAfterSeconds?: number): ApiError {
  return new ApiError({
    status,
    code,
    message: 'x',
    requestId: 'folio',
    requestIdSource: 'body',
    clientRequestId: 'folio',
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  });
}

function clientError(code: string, status = 0): ApiError {
  return new ApiError({
    status,
    code,
    message: 'x',
    requestId: 'c',
    requestIdSource: 'client',
    clientRequestId: 'c',
    isClientError: true,
  });
}

describe('política de reintentos por familia de ApiError', () => {
  it.each([
    [400, 'BAD_REQUEST'],
    [400, 'VALIDATION_FAILED'],
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [415, 'UNSUPPORTED_MEDIA_TYPE'],
    [422, 'BUSINESS_RULE_VIOLATION'],
    [422, 'TENANT_SUSPENDED'],
    [500, 'INTERNAL_ERROR'],
  ])('no reintenta %i %s', (status, code) => {
    const error = serverError(status, code);
    expect(isRetryableError(error)).toBe(false);
    expect(shouldRetryQuery(0, error)).toBe(false);
  });

  it.each(['ABORTED', 'INVALID_RESPONSE'])('no reintenta el código de cliente %s', (code) => {
    expect(shouldRetryQuery(0, clientError(code, code === 'INVALID_RESPONSE' ? 200 : 0))).toBe(false);
  });

  it('no reintenta errores que no son ApiError (errores de programación)', () => {
    expect(shouldRetryQuery(0, new Error('boom'))).toBe(false);
    expect(shouldRetryQuery(0, 'texto')).toBe(false);
  });

  it.each([
    ['NETWORK_ERROR', clientError('NETWORK_ERROR')],
    ['TIMEOUT', clientError('TIMEOUT')],
    ['429', serverError(429, 'RATE_LIMITED')],
    ['502', serverError(502, 'UPSTREAM_ERROR')],
    ['503', serverError(503, 'SERVICE_UNAVAILABLE')],
    ['504 sin envelope', serverError(504, 'UPSTREAM_ERROR')],
  ])('reintenta %s hasta MAX_QUERY_RETRIES', (_label, error) => {
    expect(isRetryableError(error)).toBe(true);
    for (let failures = 0; failures < MAX_QUERY_RETRIES; failures += 1) {
      expect(shouldRetryQuery(failures, error)).toBe(true);
    }
    expect(shouldRetryQuery(MAX_QUERY_RETRIES, error)).toBe(false);
  });

  it('backoff exponencial acotado sin Retry-After', () => {
    const error = clientError('NETWORK_ERROR');
    expect(queryRetryDelay(0, error)).toBe(1000);
    expect(queryRetryDelay(1, error)).toBe(2000);
    expect(queryRetryDelay(2, error)).toBe(4000);
    expect(queryRetryDelay(10, error)).toBe(RETRY_MAX_DELAY_MS);
    expect(queryRetryDelay(0, new Error('x'))).toBe(1000);
  });

  it('429/503 respetan Retry-After (incluido 0) en vez del backoff', () => {
    expect(queryRetryDelay(0, serverError(429, 'RATE_LIMITED', 7))).toBe(7000);
    expect(queryRetryDelay(2, serverError(503, 'SERVICE_UNAVAILABLE', 0))).toBe(0);
  });

  it('Retry-After por encima del tope: no reintenta y el retraso queda acotado', () => {
    const tooLong = serverError(429, 'RATE_LIMITED', MAX_RETRY_AFTER_MS / 1000 + 1);
    expect(shouldRetryQuery(0, tooLong)).toBe(false);
    expect(queryRetryDelay(0, tooLong)).toBe(MAX_RETRY_AFTER_MS);
    expect(shouldRetryQuery(0, serverError(429, 'RATE_LIMITED', MAX_RETRY_AFTER_MS / 1000))).toBe(true);
  });
});
