export * from './contract';
export {
  apiClient,
  createApiClient,
  DEFAULT_TIMEOUT_MS,
  type ApiClient,
  type ApiClientOptions,
  type ApiResponse,
  type FetchLike,
  type FetchResponseLike,
  type HttpMethod,
  type RequestOptions,
  type SessionHeadersProvider,
} from './client';
export {
  ApiError,
  CLIENT_ERROR_CODES,
  isApiError,
  type ApiErrorInit,
  type ClientErrorCode,
  type RequestIdSource,
} from './errors';
export { REQUEST_ID_HEADER, generateRequestId, isValidRequestId } from './request-id';
export { API_PREFIX, UnsafeApiPathError, buildApiUrl, type QueryParams, type QueryValue } from './url';
// Los mocks de prueba viven en '@/shared/api/testing' y no se re-exportan aquí.
