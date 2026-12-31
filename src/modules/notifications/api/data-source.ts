/**
 * Fuente de datos de 07-notifications: `'mock'` hasta que BE-07 publique los endpoints de §12; después, `'real'`. Mismo criterio
 * que `rbac/api/data-source.ts`: constante del módulo, no variable `VITE_*`. En un build de production el mock no está en el
 * bundle (`context/mock-availability.ts`) y se usa siempre REST.
 */
export type NotificationsDataSource = 'mock' | 'real';

export const NOTIFICATIONS_DATA_SOURCE: NotificationsDataSource = 'mock';

/** Latencia simulada del mock en la app (ms). */
export const NOTIFICATIONS_MOCK_LATENCY_MS = 300;
