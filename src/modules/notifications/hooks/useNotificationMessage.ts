import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionIdentity } from '@/modules/rbac';
import { toApiError } from '@/shared/api/query';
import { messageDetailKey } from '../api/query-keys';
import type { NotificationMessage } from '../api/types';
import { useNotificationsApi } from '../context/notifications-api-context';
import {
  blankQuery,
  dropMessages,
  isAccessLostError,
  isForbiddenError,
  isNotFoundError,
  retryUnlessAccessLost,
} from './message-cache';

/**
 * Detalle de un mensaje (`GET /notifications/messages/{messageId}`, §12.2). Un `403` o un `401` borran todos los mensajes en
 * caché, como en la lista; un `404` borra solo este, que pudo dejar de ser visible para la sesión.
 *
 * Móntalo solo con `notifications:read` confirmado (`NotificationsReadGate`).
 */
export function useNotificationMessage(messageId: string) {
  const api = useNotificationsApi();
  const identity = useSessionIdentity();
  const queryClient = useQueryClient();
  const queryKey = messageDetailKey(messageId, identity);
  const query = useQuery<NotificationMessage | null>({
    queryKey,
    queryFn: async ({ signal }) => {
      try {
        return await api.getMessage(messageId, { signal });
      } catch (raw) {
        const error = toApiError(raw);
        if (isAccessLostError(error)) {
          dropMessages(queryClient, queryKey, null);
        } else if (isNotFoundError(error)) {
          blankQuery(queryClient, queryKey, null);
        }
        throw raw;
      }
    },
    staleTime: 0,
    retry: retryUnlessAccessLost(queryClient),
  });
  const error = query.error ? toApiError(query.error) : null;
  // `null` es un borrado cuya petición se canceló antes de asentarse el error.
  const isCleared = query.data === null;
  return {
    message: query.data ?? undefined,
    error,
    isFetching: query.isFetching,
    isPending: query.isPending || (isCleared && query.isFetching),
    isForbidden: error ? isForbiddenError(error) : isCleared && !query.isFetching,
    isNotFound: error !== null && isNotFoundError(error),
    refetch: query.refetch,
  };
}
