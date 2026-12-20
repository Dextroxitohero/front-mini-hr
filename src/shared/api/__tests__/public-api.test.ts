import * as api from '@/shared/api';
import * as contract from '@/shared/api/contract';

describe('API pública de @/shared/api', () => {
  it('expone cliente, errores, request-id, URL y contrato', () => {
    expect(api.API_PREFIX).toBe('/api/v1');
    expect(api.DEFAULT_TIMEOUT_MS).toBe(30_000);
    expect(api.REQUEST_ID_HEADER).toBe('X-Request-Id');
    expect(api.CLIENT_ERROR_CODES).toEqual(['NETWORK_ERROR', 'TIMEOUT', 'ABORTED', 'INVALID_RESPONSE']);
    expect(api.PAGINATION_DEFAULT_LIMIT).toBe(20);
    expect(api.PAGINATION_MAX_LIMIT).toBe(100);
    expect(api.BASE_API_ERROR_CODES).toBe(contract.BASE_API_ERROR_CODES);
    expect(api.isValidRequestId(api.generateRequestId())).toBe(true);
    expect(api.buildApiUrl('https://gw.test', '/me', { a: 1, b: true })).toBe('https://gw.test/api/v1/me?a=1&b=true');
    expect(() => api.buildApiUrl('https://gw.test', 'https://evil.test')).toThrow(api.UnsafeApiPathError);
    expect(typeof api.createApiClient).toBe('function');
    expect(typeof api.apiClient.get).toBe('function');
    const error = new api.ApiError({
      status: 0,
      code: 'TIMEOUT',
      message: 'm',
      requestId: 'r',
      requestIdSource: 'client',
      clientRequestId: 'r',
      isClientError: true,
    });
    expect(api.isApiError(error)).toBe(true);
  });
});
