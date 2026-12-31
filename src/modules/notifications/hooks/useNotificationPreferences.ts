import { useEffect } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionIdentity } from '@/modules/rbac';
import { toApiError } from '@/shared/api/query';
import { isPreferencesKeyOf, notificationPreferenceKeys, preferencesKey } from '../api/query-keys';
import type { NotificationPreferenceInput, NotificationPreferenceList } from '../api/types';
import { useNotificationsApi } from '../context/notifications-api-context';
import { blankQuery, isAccessLostError, retryUnlessAccessLost } from './message-cache';

/** Elimina de la caché las preferencias de otra identidad. Va en el componente que desmonta la vista anterior. */
export function usePurgeOtherPreferences(identity: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    queryClient.removeQueries({
      queryKey: notificationPreferenceKeys.all,
      predicate: ({ queryKey }) => !isPreferencesKeyOf(queryKey, identity),
    });
  }, [queryClient, identity]);
}

/** Preferencias propias (`GET /notification-preferences`, §12.2). Un `401` o un `403` las borran de la caché. */
export function useNotificationPreferences() {
  const api = useNotificationsApi();
  const identity = useSessionIdentity();
  const queryClient = useQueryClient();
  const queryKey = preferencesKey(identity);
  const query = useQuery<NotificationPreferenceList | null>({
    queryKey,
    queryFn: async ({ signal }) => {
      try {
        return await api.getPreferences({ signal });
      } catch (raw) {
        if (isAccessLostError(toApiError(raw))) {
          blankQuery(queryClient, queryKey, null);
        }
        throw raw;
      }
    },
    retry: retryUnlessAccessLost(queryClient),
  });
  return {
    /** Falta mientras carga, si la lectura falló o si se borró. */
    preferences: query.data?.items,
    error: query.error ? toApiError(query.error) : null,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
}

/**
 * `PUT /notification-preferences` (§12.2). Sin actualización optimista ni toast global: la vista muestra el error.
 *
 * - `200`: la respuesta sustituye a la caché.
 * - `401` y `403`: no se vuelve a pedir nada; el error queda en la vista.
 * - Cualquier otro error: vuelve a pedir la lista. Un tipo pudo pasar a crítico o salir del catálogo, y si se perdió la
 *   respuesta el cambio pudo aplicarse.
 */
export function useUpdateNotificationPreferences() {
  const api = useNotificationsApi();
  const identity = useSessionIdentity();
  const queryClient = useQueryClient();
  const queryKey = preferencesKey(identity);
  const mutationKey = [...notificationPreferenceKeys.all, 'update', identity];

  const { mutateAsync } = useMutation({
    mutationKey,
    mutationFn: (items: readonly NotificationPreferenceInput[]) => api.updatePreferences({ items }),
    meta: { errorToast: false },
    // La respuesta no se queda en la caché de mutaciones, que la limpieza por identidad no alcanza.
    gcTime: 0,
    onSuccess: async (list) => {
      // Una lectura anterior al guardado devolvería los valores viejos.
      await queryClient.cancelQueries({ queryKey, exact: true });
      // Solo si siguen ahí: tras un cambio de identidad la respuesta no las devuelve a la caché.
      queryClient.setQueryData<NotificationPreferenceList | null>(queryKey, (current) => (current ? list : undefined));
    },
    onError: (raw) => {
      if (!isAccessLostError(toApiError(raw))) {
        void queryClient.invalidateQueries({ queryKey, exact: true });
      }
    },
  });

  return {
    /** Por key y no por instancia: sigue en curso aunque la vista se desmonte y se vuelva a montar. */
    isSaving: useIsMutating({ mutationKey }) > 0,
    /** Rechaza si falla. Con un guardado en curso no envía otro y devuelve `false`. */
    save: async (items: readonly NotificationPreferenceInput[]): Promise<boolean> => {
      if (queryClient.isMutating({ mutationKey }) > 0) {
        return false;
      }
      await mutateAsync(items);
      return true;
    },
  };
}
