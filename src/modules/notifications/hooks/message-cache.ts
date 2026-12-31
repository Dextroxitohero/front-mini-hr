import { useEffect } from 'react';
import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import type { ApiError } from '@/shared/api';
import { isUnauthenticatedError, toApiError } from '@/shared/api/query';
import { isMessageKeyOf, notificationMessageKeys } from '../api/query-keys';

/** `403` por estado o por código: un `403` con otro `code` deniega igual. */
export function isForbiddenError(error: ApiError): boolean {
  return error.status === 403 || error.code === 'FORBIDDEN';
}

/** `404`: no existe o no es visible para la sesión (§11.5). */
export function isNotFoundError(error: ApiError): boolean {
  return error.status === 404 || error.code === 'NOT_FOUND';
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

/**
 * Deja una consulta sin datos y con `error`, como si lo hubiera descubierto ella: la vista muestra el mismo estado que tras una
 * lectura fallida. Antes hay que cancelar lo que tenga en vuelo.
 */
export function failQuery(queryClient: QueryClient, queryKey: QueryKey, error: ApiError): void {
  blankQuery(queryClient, queryKey, null);
  queryClient
    .getQueryCache()
    .find({ queryKey, exact: true })
    ?.setState({ error, errorUpdatedAt: Date.now(), status: 'error', fetchStatus: 'idle' });
}

/**
 * Elimina de la caché los mensajes que la sesión actual ya no puede leer: todos si `isDenied` (perdió `notifications:read`), y
 * siempre los de otra identidad. Va en el componente que desmonta las vistas, para que ya no quede ninguna suscrita.
 */
export function usePurgeUnreadableMessages(isDenied: boolean, identity: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    queryClient.removeQueries({
      queryKey: notificationMessageKeys.all,
      predicate: ({ queryKey }) => isDenied || !isMessageKeyOf(queryKey, identity),
    });
  }, [queryClient, isDenied, identity]);
}

/** La política de reintentos del cliente, salvo para una pérdida de acceso, sea cual sea su status. */
export function retryUnlessAccessLost(queryClient: QueryClient) {
  const defaultRetry = queryClient.getDefaultOptions().queries?.retry;
  return (failureCount: number, error: Error): boolean =>
    !isAccessLostError(toApiError(error)) && typeof defaultRetry === 'function' && defaultRetry(failureCount, error);
}
