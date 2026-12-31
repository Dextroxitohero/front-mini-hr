/** Datos mock tipados de 07-notifications (§12, `propuesto`). Fijos: sin fechas ni ids generados. */
import type { NotificationMessage, NotificationPreference } from '../api/types';

export interface MockMessageRecord {
  tenantId: string;
  message: NotificationMessage;
}

const TENANT = 'mock-tenant';
const OTHER_TENANT = 'mock-other-tenant';

/** Todos los estados (también `failed` no reintentable), tipos críticos, y un mensaje de otro tenant que nunca debe verse. */
export const MOCK_NOTIFICATION_MESSAGES: readonly MockMessageRecord[] = [
  {
    tenantId: TENANT,
    message: {
      id: 'mock-notification-queued',
      channel: 'email',
      eventType: 'invitation',
      templateCode: 'invitation',
      templateVersion: 1,
      recipient: 'a***@e***.com',
      status: 'queued',
      retryable: false,
      attempts: 0,
      createdAt: '2026-12-31T18:30:00.000Z',
      sentAt: null,
      deliveredAt: null,
    },
  },
  {
    tenantId: TENANT,
    message: {
      id: 'mock-notification-sent',
      channel: 'email',
      eventType: 'otp',
      templateCode: 'otp',
      templateVersion: 2,
      recipient: 'b***@e***.com',
      status: 'sent',
      retryable: false,
      attempts: 1,
      createdAt: '2026-12-31T17:00:00.000Z',
      sentAt: '2026-12-31T17:00:04.000Z',
      deliveredAt: null,
    },
  },
  {
    tenantId: TENANT,
    message: {
      id: 'mock-notification-delivered',
      channel: 'email',
      eventType: 'welcome',
      templateCode: 'welcome',
      templateVersion: 1,
      recipient: 'c***@e***.com.mx',
      status: 'delivered',
      retryable: false,
      attempts: 1,
      createdAt: '2026-12-30T15:10:00.000Z',
      sentAt: '2026-12-30T15:10:03.000Z',
      deliveredAt: '2026-12-30T15:10:09.000Z',
    },
  },
  {
    tenantId: TENANT,
    message: {
      id: 'mock-notification-failed-retryable',
      channel: 'email',
      eventType: 'password-recovery',
      templateCode: 'password-recovery',
      templateVersion: 1,
      recipient: 'd***@e***.com',
      status: 'failed',
      retryable: true,
      attempts: 3,
      createdAt: '2026-12-29T12:00:00.000Z',
      sentAt: null,
      deliveredAt: null,
    },
  },
  {
    tenantId: TENANT,
    message: {
      id: 'mock-notification-failed',
      channel: 'email',
      eventType: 'invitation',
      templateCode: 'invitation',
      templateVersion: 1,
      recipient: 'f***@e***.com',
      status: 'failed',
      retryable: false,
      attempts: 1,
      createdAt: '2026-12-28T09:45:00.000Z',
      sentAt: null,
      deliveredAt: null,
    },
  },
  {
    tenantId: OTHER_TENANT,
    message: {
      id: 'mock-notification-other-tenant',
      channel: 'email',
      eventType: 'welcome',
      templateCode: 'welcome',
      templateVersion: 1,
      recipient: 'z***@o***.com',
      status: 'failed',
      retryable: true,
      attempts: 2,
      createdAt: '2026-12-31T19:00:00.000Z',
      sentAt: null,
      deliveredAt: null,
    },
  },
];

export const MOCK_NOTIFICATION_PREFERENCES: readonly NotificationPreference[] = [
  { eventType: 'otp', channel: 'email', allowed: true, critical: true },
  { eventType: 'password-recovery', channel: 'email', allowed: true, critical: true },
  { eventType: 'invitation', channel: 'email', allowed: true, critical: false },
  { eventType: 'welcome', channel: 'email', allowed: false, critical: false },
];
