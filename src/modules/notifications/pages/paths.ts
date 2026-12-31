/** Rutas del módulo (`src/app/router/routes.tsx`). En `/admin` no hay ninguna (05-rbac regla 3). */
export const NOTIFICATIONS_PATH = '/app/notificaciones';
export const NOTIFICATIONS_HISTORY_PATH = `${NOTIFICATIONS_PATH}/historial`;
/** El id es opaco: se codifica para que nunca altere la ruta. */
export const notificationMessagePath = (messageId: string) => `${NOTIFICATIONS_HISTORY_PATH}/${encodeURIComponent(messageId)}`;
export const NOTIFICATION_PREFERENCES_PATH = `${NOTIFICATIONS_PATH}/preferencias`;
export const EMPLOYEE_NOTIFICATION_PREFERENCES_PATH = '/me/notificaciones';
