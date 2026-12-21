import { MutationCache, QueryCache, QueryClient, type MutationKey, type QueryKey } from '@tanstack/react-query';
import { notify, type NotifyErrorOptions } from '@/shared/ui/toast';
import type { ApiError } from '../errors';
import { isUnauthenticatedError, toApiError } from './errors';
import { DEFAULT_MUTATION_ERROR_TITLE } from './meta';
import { queryRetryDelay, shouldRetryQuery } from './retry';

/** Origen de un error global: qué query o mutación falló. */
export type ApiErrorSource = { type: 'query'; queryKey: QueryKey } | { type: 'mutation'; mutationKey?: MutationKey };

/**
 * Punto de extensión para la sesión cuando el Gateway responde 401 `UNAUTHENTICATED`.
 * Auth está pendiente de ADR-004: aquí **no** se cierra sesión ni se redirige; FE-02 conectará
 * este callback (p. ej. renovar sesión o `signOut()` + ir a login).
 */
export type UnauthenticatedHandler = (error: ApiError, source: ApiErrorSource) => void;

export interface CreateQueryClientOptions {
  onUnauthenticated?: UnauthenticatedHandler;
  /** Observabilidad: recibe todo error ya normalizado (no se muestra nada en UI). */
  onError?: (error: ApiError, source: ApiErrorSource) => void;
  /** Toast de error; default `notify.error` (FE-01-013). Inyectable para pruebas. */
  notifyError?: (title: string, options: NotifyErrorOptions) => void;
}

/** Defaults de caché/revalidación (documentados en README.md de esta carpeta). */
export const QUERY_STALE_TIME_MS = 30_000;
export const QUERY_GC_TIME_MS = 5 * 60_000;

/**
 * Crea un `QueryClient` nuevo con la política de errores, reintentos y caché de mini-HR.
 * No hay singleton global: la app crea uno en `QueryProvider` y cada prueba el suyo.
 */
export function createQueryClient(options: CreateQueryClientOptions = {}): QueryClient {
  const notifyError = options.notifyError ?? ((title, opts) => notify.error(title, opts));

  const handleError = (raw: unknown, source: ApiErrorSource, toastTitle: string | undefined): void => {
    const error = toApiError(raw);
    options.onError?.(error, source);
    if (isUnauthenticatedError(error)) {
      options.onUnauthenticated?.(error, source);
      return;
    }
    if (toastTitle && error.code !== 'ABORTED') {
      // `error.message` ya es seguro (envelope §5 o texto genérico de FE-01-007).
      notifyError(toastTitle, { description: error.message, requestId: error.requestId });
    }
  };

  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        handleError(error, { type: 'query', queryKey: query.queryKey }, query.meta?.errorToast);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _onMutateResult, mutation) => {
        const configured = mutation.meta?.errorToast;
        const title = configured === false ? undefined : (configured ?? DEFAULT_MUTATION_ERROR_TITLE);
        handleError(error, { type: 'mutation', mutationKey: mutation.options.mutationKey }, title);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: QUERY_STALE_TIME_MS,
        gcTime: QUERY_GC_TIME_MS,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        refetchOnMount: true,
        retry: shouldRetryQuery,
        retryDelay: queryRetryDelay,
      },
      mutations: {
        // Las escrituras no son idempotentes hasta que exista `Idempotency-Key` (§4).
        retry: false,
      },
    },
  });
}
