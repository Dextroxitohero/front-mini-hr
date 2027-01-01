import { useEffect } from 'react';
import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import type { ApiError } from '@/shared/api';
import { isUnauthenticatedError, toApiError } from '@/shared/api/query';
import { auditLogKeys, isAuditKeyOf } from '../api/query-keys';

// Mismo patrón que `notifications/hooks/message-cache.ts`, que no es parte de la API pública de ese módulo.

/** `403` por estado o por código: un `403` con otro `code` deniega igual. */
export function isForbiddenError(error: ApiError): boolean {
  return error.status === 403 || error.code === 'FORBIDDEN';
}

/** `404`: no existe o está fuera del ámbito de la sesión (§11.5). */
export function isNotFoundError(error: ApiError): boolean {
  return error.status === 404 || error.code === 'NOT_FOUND';
}

/** El servidor ya no autoriza a esta sesión: lo cargado antes deja de poder mostrarse. */
export function isAccessLostError(error: ApiError): boolean {
  return isForbiddenError(error) || isUnauthenticatedError(error);
}

/**
 * Borra los datos de una consulta en vuelo sin quitarla de la caché: `removeQueries` dejaría la vista sin el error y
 * `resetQueries` volvería a pedir. TanStack Query guarda el estado previo a la petición y lo restaura si se cancela con `revert`;
 * `setState` no toca esa copia y `setQueryData` sí, por eso antes se escribe `blank`.
 */
export function blankQuery(queryClient: QueryClient, queryKey: QueryKey, blank: unknown): void {
  const cached = queryClient.getQueryCache().find({ queryKey, exact: true });
  if (cached) {
    queryClient.setQueryData(queryKey, blank, { updatedAt: 0 });
    cached.setState({ data: undefined, dataUpdatedAt: 0, error: null, status: 'pending' });
  }
}

/** Al perder el acceso borra la consulta que lo descubrió y los demás eventos en caché: otros filtros y detalles. */
export function dropEvents(queryClient: QueryClient, queryKey: QueryKey, blank: unknown): void {
  blankQuery(queryClient, queryKey, blank);
  queryClient.removeQueries({ queryKey: auditLogKeys.all, type: 'inactive' });
}

/**
 * Lo mismo que `dropEvents` cuando la pérdida de sesión no la descubre una consulta (la exportación): todas las de `identity` quedan
 * sin datos y con `error`, como si lo hubieran descubierto ellas.
 */
export async function failEvents(queryClient: QueryClient, identity: string, error: ApiError): Promise<void> {
  const ownEvents = {
    queryKey: auditLogKeys.all,
    predicate: ({ queryKey }: { queryKey: QueryKey }) => isAuditKeyOf(queryKey, identity),
  };
  // Una página que ya estuviera en camino devolvería los eventos.
  await queryClient.cancelQueries(ownEvents);
  for (const query of queryClient.getQueryCache().findAll(ownEvents)) {
    query.setState({ data: undefined, dataUpdatedAt: 0, error, errorUpdatedAt: Date.now(), status: 'error', fetchStatus: 'idle' });
  }
}

/**
 * Elimina de la caché los eventos que la sesión actual ya no puede leer: todos si `isDenied`, y siempre los de otra identidad. Va
 * en el componente que desmonta las vistas, para que ya no quede ninguna suscrita.
 */
export function usePurgeUnreadableEvents(isDenied: boolean, identity: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    queryClient.removeQueries({
      queryKey: auditLogKeys.all,
      predicate: ({ queryKey }) => isDenied || !isAuditKeyOf(queryKey, identity),
    });
  }, [queryClient, isDenied, identity]);
}

/** La política de reintentos del cliente, salvo para una pérdida de acceso, sea cual sea su status. */
export function retryUnlessAccessLost(queryClient: QueryClient) {
  const defaultRetry = queryClient.getDefaultOptions().queries?.retry;
  return (failureCount: number, error: Error): boolean =>
    !isAccessLostError(toApiError(error)) && typeof defaultRetry === 'function' && defaultRetry(failureCount, error);
}
