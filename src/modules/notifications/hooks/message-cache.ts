import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { ApiError } from '@/shared/api';
import { isUnauthenticatedError, toApiError } from '@/shared/api/query';
import { notificationMessageKeys } from '../api/query-keys';

/** `403` por estado o por código: un `403` con otro `code` deniega igual. */
export function isForbiddenError(error: ApiError): boolean {
  return error.status === 403 || error.code === 'FORBIDDEN';
}

/** El servidor ya no autoriza a esta sesión a leer mensajes: lo cargado antes deja de poder mostrarse. */
export function isAccessLostError(error: ApiError): boolean {
  return isForbiddenError(error) || isUnauthenticatedError(error);
}

/**
 * Borra los datos de una consulta en vuelo sin quitarla de la caché: `removeQueries` dejaría la vista sin el error y
 * `resetQueries` volvería a pedir. TanStack Query guarda el estado previo a la petición y lo restaura si se cancela con
 * `revert`; `setState` no toca esa copia y `setQueryData` sí, por eso antes se escribe `blank` (mismo patrón que
 * `rbac/hooks/useAuditEvents.ts`).
 */
export function blankQuery(queryClient: QueryClient, queryKey: QueryKey, blank: unknown): void {
  const cached = queryClient.getQueryCache().find({ queryKey, exact: true });
  if (cached) {
    queryClient.setQueryData(queryKey, blank, { updatedAt: 0 });
    cached.setState({ data: undefined, dataUpdatedAt: 0, error: null, status: 'pending' });
  }
}

/**
 * Al perder el acceso borra la consulta que lo descubrió y todo lo demás que hubiera de mensajes: los listados con otros
 * filtros y los detalles, que si no reaparecerían al volver a ellos.
 */
export function dropMessages(queryClient: QueryClient, queryKey: QueryKey, blank: unknown): void {
  blankQuery(queryClient, queryKey, blank);
  queryClient.removeQueries({ queryKey: notificationMessageKeys.all, type: 'inactive' });
}

/** La política de reintentos del cliente, salvo para una pérdida de acceso, sea cual sea su status. */
export function retryUnlessAccessLost(queryClient: QueryClient) {
  const defaultRetry = queryClient.getDefaultOptions().queries?.retry;
  return (failureCount: number, error: Error): boolean =>
    !isAccessLostError(toApiError(error)) && typeof defaultRetry === 'function' && defaultRetry(failureCount, error);
}
