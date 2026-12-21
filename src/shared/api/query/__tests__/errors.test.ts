import { ApiError, UnsafeApiPathError, isApiError } from '@/shared/api';
import { isUnauthenticatedError, toApiError } from '@/shared/api/query';

describe('toApiError', () => {
  it('devuelve el mismo ApiError', () => {
    const error = new ApiError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'No existe.',
      requestId: 'folio-1',
      requestIdSource: 'body',
      clientRequestId: 'c-1',
    });
    expect(toApiError(error)).toBe(error);
  });

  it.each([
    ['Error con texto interno', new Error('SELECT * FROM secret at /srv/app.js')],
    ['UnsafeApiPathError', new UnsafeApiPathError('https://evil.com')],
    ['string', 'stack trace'],
    ['undefined', undefined],
  ])('normaliza %s a INTERNAL_ERROR seguro con folio de cliente', (_label, raw) => {
    const error = toApiError(raw);
    expect(isApiError(error)).toBe(true);
    expect(error).toMatchObject({ status: 0, code: 'INTERNAL_ERROR', isClientError: true, requestIdSource: 'client' });
    expect(error.message).toBe('Ocurrió un error inesperado. Intenta de nuevo en unos momentos.');
    expect(error.message).not.toMatch(/SELECT|stack|evil/);
    expect(error.requestId).toMatch(/^[A-Za-z0-9._-]{1,128}$/);
    expect(error.cause).toBe(raw);
  });

  it('isUnauthenticatedError detecta 401 o el código UNAUTHENTICATED', () => {
    const base = { message: 'x', requestId: 'r', requestIdSource: 'body' as const, clientRequestId: 'r' };
    expect(isUnauthenticatedError(new ApiError({ ...base, status: 401, code: 'UNAUTHENTICATED' }))).toBe(true);
    expect(isUnauthenticatedError(new ApiError({ ...base, status: 401, code: 'TOKEN_EXPIRED' }))).toBe(true);
    expect(isUnauthenticatedError(new ApiError({ ...base, status: 403, code: 'FORBIDDEN' }))).toBe(false);
  });
});
