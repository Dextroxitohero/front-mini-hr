import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { effectivePermissionsKey, useSessionIdentity } from '@/modules/rbac';
import { isUnauthenticatedError, toApiError } from '@/shared/api/query';
import { messageDetailKey, notificationMessageKeys } from '../api/query-keys';
import type { NotificationMessage } from '../api/types';
import { useNotificationsApi } from '../context/notifications-api-context';
import { dropMessages, failQuery, isForbiddenError, isNotFoundError } from './message-cache';

/**
 * `POST /notifications/messages/{messageId}/retry` (`notifications:retry`, §12.2). Sin actualización optimista ni toast global:
 * la vista muestra el error.
 *
 * - `202`: escribe la respuesta en el detalle e invalida las listas.
 * - `404` y `401`: el detalle pasa al mismo estado que si lo hubiera descubierto la lectura.
 * - `403`: vuelve a pedir los permisos efectivos, que estaban desactualizados.
 * - Cualquier otro error, incluido el `409`: recarga detalle y listas; el estado pudo cambiar aunque la respuesta se perdiera.
 */
export function useRetryNotificationMessage(messageId: string) {
  const api = useNotificationsApi();
  const identity = useSessionIdentity();
  const queryClient = useQueryClient();
  const detailKey = messageDetailKey(messageId, identity);
  const mutationKey = [...notificationMessageKeys.all, 'retry', messageId, identity];
  const refreshLists = () => void queryClient.invalidateQueries({ queryKey: notificationMessageKeys.lists() });

  const { mutateAsync } = useMutation({
    mutationKey,
    mutationFn: () => api.retryMessage(messageId),
    meta: { errorToast: false },
    // La respuesta no se queda en la caché de mutaciones, que la limpieza de mensajes no alcanza.
    gcTime: 0,
    onSuccess: async (message) => {
      // Una recarga anterior al reintento devolvería el estado viejo.
      await queryClient.cancelQueries({ queryKey: detailKey, exact: true });
      // Solo si el detalle sigue ahí: si entretanto se retiró el acceso, la respuesta no lo devuelve a la caché.
      queryClient.setQueryData<NotificationMessage | null>(detailKey, (current) => (current ? message : undefined));
      refreshLists();
    },
    onError: async (raw) => {
      const error = toApiError(raw);
      if (isNotFoundError(error) || isUnauthenticatedError(error)) {
        await queryClient.cancelQueries({ queryKey: detailKey, exact: true });
        if (isUnauthenticatedError(error)) {
          dropMessages(queryClient, detailKey, null);
        }
        failQuery(queryClient, detailKey, error);
        refreshLists();
      } else if (isForbiddenError(error)) {
        void queryClient.invalidateQueries({ queryKey: effectivePermissionsKey });
      } else {
        void queryClient.invalidateQueries({ queryKey: detailKey, exact: true });
        refreshLists();
      }
    },
  });

  return {
    /** Por key y no por instancia: sigue en curso aunque la vista se desmonte y se vuelva a montar. */
    isRetrying: useIsMutating({ mutationKey }) > 0,
    /** Rechaza si falla. Con un reintento de este mensaje en curso no envía otro y devuelve `false`. */
    retry: async (): Promise<boolean> => {
      if (queryClient.isMutating({ mutationKey }) > 0) {
        return false;
      }
      await mutateAsync();
      return true;
    },
  };
}
