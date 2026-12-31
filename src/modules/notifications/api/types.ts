/** Tipos de 07-notifications según `contracts/API.md` §12 (`propuesto`). */
import type { IsoInstant, OpaqueId, PaginationParams } from '@/shared/api';
import type { PermissionKey } from '@/shared/auth';

/** Permisos del módulo (§12.4). Solo existen en tenant; las preferencias propias solo requieren sesión. */
export const NOTIFICATIONS_PERMISSIONS = {
  read: 'notifications:read',
  retry: 'notifications:retry',
} as const satisfies Record<string, PermissionKey>;

/** Códigos de error propios del módulo (§12.3). */
export const NOTIFICATIONS_ERROR_CODES = ['NOTIFICATIONS_CRITICAL_PREFERENCE'] as const;
export type NotificationsErrorCode = (typeof NOTIFICATIONS_ERROR_CODES)[number];
export const NOTIFICATIONS_CRITICAL_PREFERENCE: NotificationsErrorCode = 'NOTIFICATIONS_CRITICAL_PREFERENCE';

export const NOTIFICATION_STATUSES = ['queued', 'sent', 'delivered', 'failed'] as const;
export type KnownNotificationStatus = (typeof NOTIFICATION_STATUSES)[number];
/** Abierto: un estado nuevo del servidor es un cambio compatible (§2) y la UI lo muestra como «Desconocido». */
export type NotificationStatusValue = KnownNotificationStatus | (string & {});

/**
 * Catálogo del servidor (propuesta inicial de §12.1), abierto a tipos nuevos. Qué tipos son críticos lo dice `critical` en
 * cada preferencia; el cliente no lo deduce de esta lista (spec regla 6).
 */
export const NOTIFICATION_EVENT_TYPES = ['otp', 'password-recovery', 'invitation', 'welcome'] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number] | (string & {});

/** Canales conocidos (códigos de `canales_comunicacion`), abierto a valores nuevos. */
export const NOTIFICATION_CHANNELS = ['email'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number] | (string & {});

export interface NotificationMessage {
  id: OpaqueId;
  channel: NotificationChannel;
  eventType: NotificationEventType;
  templateCode: string;
  templateVersion: number;
  /**
   * Dirección enmascarada por el servidor, tal cual. `null` si el servidor no pudo enmascararla, o si la recibida no tiene el
   * formato de §12.1 y el cliente la descartó (`masked-recipient.ts`). La UI debe indicar que no está disponible.
   */
  recipient: string | null;
  status: NotificationStatusValue;
  /** Solo es `true` con `status: 'failed'`. */
  retryable: boolean;
  attempts: number;
  createdAt: IsoInstant;
  sentAt: IsoInstant | null;
  deliveredAt: IsoInstant | null;
}

export interface NotificationPreference {
  eventType: NotificationEventType;
  channel: NotificationChannel;
  allowed: boolean;
  /** Lo decide el servidor. Si es `true`, `allowed` siempre es `true`. */
  critical: boolean;
}

export interface NotificationPreferenceList {
  items: NotificationPreference[];
}

export type NotificationPreferenceInput = Pick<NotificationPreference, 'eventType' | 'channel' | 'allowed'>;

export interface NotificationPreferencesInput {
  items: readonly NotificationPreferenceInput[];
}

export type NotificationMessageSortField = 'createdAt';

export interface NotificationMessageListParams extends PaginationParams<NotificationMessageSortField> {
  status?: KnownNotificationStatus;
  channel?: NotificationChannel;
  eventType?: NotificationEventType;
}
