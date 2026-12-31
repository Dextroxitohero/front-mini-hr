import { createContext, useContext } from 'react';
import type { NotificationsApi } from '../api/notifications-api';

export const NotificationsApiContext = createContext<NotificationsApi | null>(null);

/** Adaptador de datos del `NotificationsApiProvider` más cercano. */
export function useNotificationsApi(): NotificationsApi {
  const api = useContext(NotificationsApiContext);
  if (!api) {
    throw new Error('useNotificationsApi debe usarse dentro de <NotificationsApiProvider>.');
  }
  return api;
}
