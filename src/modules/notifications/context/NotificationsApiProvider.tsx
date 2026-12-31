import { useMemo, type ReactNode } from 'react';
import { apiClient } from '@/shared/api';
import { useSession } from '@/shared/auth';
import { NOTIFICATIONS_DATA_SOURCE, NOTIFICATIONS_MOCK_LATENCY_MS, type NotificationsDataSource } from '../api/data-source';
import { createRestNotificationsApi, type NotificationsApi } from '../api/notifications-api';
import { AVAILABLE_MOCK_NOTIFICATIONS_API } from './mock-availability';
import { NotificationsApiContext } from './notifications-api-context';

export interface NotificationsApiProviderProps {
  children: ReactNode;
  /** Adaptador explícito (pruebas). Si falta, se elige según `source`. */
  api?: NotificationsApi;
  /** Por defecto `NOTIFICATIONS_DATA_SOURCE`. En production se ignora y siempre es REST. */
  source?: NotificationsDataSource;
}

/** Provee el adaptador de 07-notifications a las rutas del módulo. */
export function NotificationsApiProvider({ children, api, source = NOTIFICATIONS_DATA_SOURCE }: NotificationsApiProviderProps) {
  const { session } = useSession();
  const value = useMemo<NotificationsApi>(() => {
    if (api) {
      return api;
    }
    const createMock = AVAILABLE_MOCK_NOTIFICATIONS_API;
    if (source === 'real' || createMock === null) {
      return createRestNotificationsApi(apiClient);
    }
    return createMock({ session, latencyMs: NOTIFICATIONS_MOCK_LATENCY_MS });
  }, [api, source, session]);
  return <NotificationsApiContext.Provider value={value}>{children}</NotificationsApiContext.Provider>;
}
