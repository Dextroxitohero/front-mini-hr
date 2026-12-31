import { ApiError, apiClient, type ApiClient, type ApiResponse, type PaginatedResponse } from '@/shared/api';
import { safeMessageFor } from '@/shared/api/errors';
import { parseItems, parseNotificationMessage, parseNotificationPreferenceList } from './parse';
import type {
  NotificationMessage,
  NotificationMessageListParams,
  NotificationMessageSortField,
  NotificationPreferenceList,
  NotificationPreferencesInput,
} from './types';

export interface NotificationsRequestOptions {
  signal?: AbortSignal;
}

/**
 * Adaptador de datos de 07-notifications (§12.2). Dos implementaciones con la misma forma: `createRestNotificationsApi` (Gateway)
 * y `createMockNotificationsApi` (`../mocks`), elegidas en `NotificationsApiProvider`. Ambas lanzan `ApiError` (§5).
 * El webhook del proveedor no es para el navegador y no está aquí.
 */
export interface NotificationsApi {
  /** `GET /api/v1/notifications/messages` (`notifications:read`), paginado por cursor (§6). */
  listMessages(
    params?: NotificationMessageListParams,
    options?: NotificationsRequestOptions,
  ): Promise<PaginatedResponse<NotificationMessage>>;
  /** `GET /api/v1/notifications/messages/{messageId}` (`notifications:read`). `NOT_FOUND` incluye los de otro tenant. */
  getMessage(messageId: string, options?: NotificationsRequestOptions): Promise<NotificationMessage>;
  /**
   * `POST /api/v1/notifications/messages/{messageId}/retry` (`notifications:retry`) → `202` con `status: 'queued'`.
   * Errores: `NOT_FOUND`; `CONFLICT` (409) si ya no es reintentable.
   */
  retryMessage(messageId: string, options?: NotificationsRequestOptions): Promise<NotificationMessage>;
  /** `GET /api/v1/notification-preferences` (solo sesión): las propias. */
  getPreferences(options?: NotificationsRequestOptions): Promise<NotificationPreferenceList>;
  /**
   * `PUT /api/v1/notification-preferences` (solo sesión): reemplaza las indicadas; idempotente. Errores: `VALIDATION_FAILED`;
   * `NOTIFICATIONS_CRITICAL_PREFERENCE` (422) al desactivar un tipo crítico.
   */
  updatePreferences(input: NotificationPreferencesInput, options?: NotificationsRequestOptions): Promise<NotificationPreferenceList>;
}

const MESSAGES_PATH = '/notifications/messages';
const PREFERENCES_PATH = '/notification-preferences';

/** El id es opaco: se codifica para que nunca altere la ruta. */
function messagePath(messageId: string): string {
  return `${MESSAGES_PATH}/${encodeURIComponent(messageId)}`;
}

/** Igual que `getPage` con una página mal formada. El error no lleva el cuerpo recibido: podría traer una dirección completa. */
function validated<T>(response: ApiResponse<unknown>, parsed: T | null): T {
  if (parsed === null) {
    const { status, requestId, requestIdSource, clientRequestId } = response;
    throw new ApiError({
      status,
      code: 'INVALID_RESPONSE',
      message: safeMessageFor('INVALID_RESPONSE'),
      requestId,
      requestIdSource,
      clientRequestId,
      isClientError: true,
    });
  }
  return parsed;
}

export function createRestNotificationsApi(client: ApiClient = apiClient): NotificationsApi {
  return {
    async listMessages({ status, channel, eventType, ...pagination } = {}, { signal } = {}) {
      const response = await client.getPage<unknown, NotificationMessageSortField>(MESSAGES_PATH, pagination, {
        signal,
        query: { status, channel, eventType },
      });
      const { items, page } = response.data;
      return { items: validated(response, parseItems(items, parseNotificationMessage)), page };
    },
    async getMessage(messageId, { signal } = {}) {
      const response = await client.get<unknown>(messagePath(messageId), { signal });
      return validated(response, parseNotificationMessage(response.data));
    },
    async retryMessage(messageId, { signal } = {}) {
      const response = await client.post<unknown>(`${messagePath(messageId)}/retry`, undefined, { signal });
      return validated(response, parseNotificationMessage(response.data));
    },
    async getPreferences({ signal } = {}) {
      const response = await client.get<unknown>(PREFERENCES_PATH, { signal });
      return validated(response, parseNotificationPreferenceList(response.data));
    },
    async updatePreferences({ items }, { signal } = {}) {
      const body = { items: items.map(({ eventType, channel, allowed }) => ({ eventType, channel, allowed })) };
      const response = await client.put<unknown>(PREFERENCES_PATH, body, { signal });
      return validated(response, parseNotificationPreferenceList(response.data));
    },
  };
}
