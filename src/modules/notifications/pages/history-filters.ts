import { NOTIFICATION_CHANNELS, NOTIFICATION_EVENT_TYPES, NOTIFICATION_STATUSES } from '../api/types';
import type { NotificationMessageFilters } from '../hooks/useNotificationMessages';

export type HistoryFilterName = keyof NotificationMessageFilters;

function knownValue<T extends string>(params: URLSearchParams, name: HistoryFilterName, known: readonly T[]): Partial<Record<string, T>> {
  const raw = params.get(name);
  const value = known.find((candidate) => candidate === raw);
  return value === undefined ? {} : { [name]: value };
}

/** Filtros del historial en la query string, con los nombres de §12.2. Un valor que no se conoce se ignora: no llega al servidor. */
export function readHistoryFilters(params: URLSearchParams): NotificationMessageFilters {
  return {
    ...knownValue(params, 'status', NOTIFICATION_STATUSES),
    ...knownValue(params, 'channel', NOTIFICATION_CHANNELS),
    ...knownValue(params, 'eventType', NOTIFICATION_EVENT_TYPES),
  };
}

/** Query string (`?status=failed`, o vacía) para ir al detalle y volver al historial sin perder los filtros. */
export function historySearch(filters: NotificationMessageFilters): string {
  const search = new URLSearchParams(filters as Record<string, string>).toString();
  return search && `?${search}`;
}
