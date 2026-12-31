import {
  NOTIFICATION_STATUSES,
  type KnownNotificationStatus,
  type NotificationMessage,
  type NotificationMessageListParams,
} from '../api/types';

/** Grupos de la UI que §12.2 no puede pedir en una sola llamada: `status` admite un único valor y no hay filtro por `retryable`. */
export const STATUS_GROUPS = ['sent-delivered', 'failed-retryable'] as const;
export const HISTORY_STATUSES = [...NOTIFICATION_STATUSES, ...STATUS_GROUPS] as const;
export type HistoryStatus = (typeof HISTORY_STATUSES)[number];

export type NotificationMessageFilters = Pick<NotificationMessageListParams, 'channel' | 'eventType'> & { status?: HistoryStatus };

type ServerFilters = Pick<NotificationMessageListParams, 'status' | 'channel' | 'eventType'>;

interface StatusGroup {
  /** Lo que sí puede acotar el servidor. */
  status?: KnownNotificationStatus;
  /** Lo que falta, sobre cada página recibida. */
  matches: (message: NotificationMessage) => boolean;
}

const GROUPS: Record<(typeof STATUS_GROUPS)[number], StatusGroup> = {
  'sent-delivered': { matches: ({ status }) => status === 'sent' || status === 'delivered' },
  'failed-retryable': { status: 'failed', matches: ({ status, retryable }) => status === 'failed' && retryable },
};

/** Reparte los filtros de la UI entre los parámetros de §12.2 y lo que queda por filtrar en cliente. */
export function splitFilters({ status, ...rest }: NotificationMessageFilters): {
  params: ServerFilters;
  matches?: StatusGroup['matches'];
} {
  if (status === 'sent-delivered' || status === 'failed-retryable') {
    const group = GROUPS[status];
    return { params: { ...rest, ...(group.status && { status: group.status }) }, matches: group.matches };
  }
  return { params: { ...rest, ...(status && { status }) } };
}
