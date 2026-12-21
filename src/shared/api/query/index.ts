export { isUnauthenticatedError, toApiError } from './errors';
export { DEFAULT_MUTATION_ERROR_TITLE, type ApiMutationMeta, type ApiQueryMeta } from './meta';
export { cursorQueryOptions, flattenPages, getNextCursor, type CursorQueryOptionsInit } from './pagination';
export {
  QUERY_GC_TIME_MS,
  QUERY_STALE_TIME_MS,
  createQueryClient,
  type ApiErrorSource,
  type CreateQueryClientOptions,
  type UnauthenticatedHandler,
} from './query-client';
export { createQueryKeys, type QueryKeyFactory } from './query-keys';
export {
  MAX_QUERY_RETRIES,
  MAX_RETRY_AFTER_MS,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
  isRetryableError,
  queryRetryDelay,
  shouldRetryQuery,
} from './retry';
// Utilidades de prueba en '@/shared/api/query/testing' (no se re-exportan aquí).
