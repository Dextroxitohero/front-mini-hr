import { useMemo } from 'react';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useSessionIdentity } from '@/modules/rbac/hooks/useSessionIdentity';
import type { PaginatedResponse } from '@/shared/api';
import { cursorQueryOptions, flattenPages, toApiError } from '@/shared/api/query';
import { notificationMessageKeys } from '../api/query-keys';
import type { NotificationMessage, NotificationMessageListParams } from '../api/types';
import { useNotificationsApi } from '../context/notifications-api-context';
import { dropMessages, isAccessLostError, isForbiddenError, retryUnlessAccessLost } from './message-cache';

export const NOTIFICATION_MESSAGES_PAGE_SIZE = 20;

export type NotificationMessageFilters = Pick<NotificationMessageListParams, 'status' | 'channel' | 'eventType'>;

type Pages = InfiniteData<PaginatedResponse<NotificationMessage>>;

const NO_PAGES: Pages = { pages: [], pageParams: [] };

/** Mensajes de las páginas cargadas. Si el backend repite un `id` entre páginas, queda la primera aparición. */
export function messagesOf(data: Pages | undefined): NotificationMessage[] {
  const byId = new Map<string, NotificationMessage>();
  for (const message of flattenPages(data)) {
    if (!byId.has(message.id)) {
      byId.set(message.id, message);
    }
  }
  return [...byId.values()];
}

/**
 * Historial de mensajes (`GET /notifications/messages`, §12.2), paginado por cursor y del más reciente al más antiguo. Los
 * filtros y la identidad de sesión forman parte de la key. Siempre se revalida al montar: el estado de un mensaje cambia solo.
 *
 * Un `403` o un `401` borran de la caché todos los mensajes ya cargados: solo una respuesta correcta los devuelve.
 *
 * Móntalo solo con `notifications:read` confirmado (`NotificationsReadGate`): pide la lista en cuanto se monta.
 */
export function useNotificationMessages(filters: NotificationMessageFilters) {
  const api = useNotificationsApi();
  const identity = useSessionIdentity();
  const queryClient = useQueryClient();
  const queryKey = notificationMessageKeys.list({ ...filters, identity });
  const query = useInfiniteQuery({
    ...cursorQueryOptions({
      queryKey,
      limit: NOTIFICATION_MESSAGES_PAGE_SIZE,
      fetchPage: async (pagination, { signal }) => {
        try {
          return await api.listMessages({ ...filters, ...pagination }, { signal });
        } catch (error) {
          // Aquí y no en un efecto: el borrado no depende de que la vista siga montada.
          if (isAccessLostError(toApiError(error))) {
            dropMessages(queryClient, queryKey, NO_PAGES);
          }
          throw error;
        }
      },
    }),
    staleTime: 0,
    retry: retryUnlessAccessLost(queryClient),
  });
  // Una respuesta correcta trae al menos una página: cero es un borrado cuya petición se canceló antes de asentarse el error.
  const isCleared = query.data?.pages.length === 0;
  const data = isCleared ? undefined : query.data;
  const messages = useMemo(() => messagesOf(data), [data]);
  return {
    ...query,
    data,
    messages,
    isPending: query.isPending || (isCleared && query.isFetching),
    isForbidden: query.error ? isForbiddenError(toApiError(query.error)) : isCleared && !query.isFetching,
  };
}
