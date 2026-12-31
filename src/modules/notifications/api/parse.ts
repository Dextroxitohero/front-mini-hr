/**
 * Validación en tiempo de ejecución de las respuestas de §12. Devuelven `null` si la forma no es válida y copian solo los
 * campos del contrato: un cuerpo de mensaje, un código o un token que llegara de más no entra en la caché ni en la UI.
 */
import { parseInstant } from '@/shared/datetime';
import { isMaskedRecipient } from './masked-recipient';
import type { NotificationMessage, NotificationPreference, NotificationPreferenceList } from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isCount(value: unknown, min: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= min;
}

function isInstant(value: unknown): value is string {
  try {
    parseInstant(value);
    return true;
  } catch {
    return false;
  }
}

function isInstantOrNull(value: unknown): value is string | null {
  return value === null || isInstant(value);
}

/** Todos los elementos o ninguno: una lista con un elemento mal formado no es de fiar. */
export function parseItems<T>(items: readonly unknown[], parse: (item: unknown) => T | null): T[] | null {
  const parsed: T[] = [];
  for (const item of items) {
    const value = parse(item);
    if (value === null) {
      return null;
    }
    parsed.push(value);
  }
  return parsed;
}

/**
 * Dos desviaciones no invalidan el mensaje, porque hay una lectura segura: un `recipient` sin enmascarar pasa a `null` (un solo
 * registro no deja sin historial a todo el tenant) y `retryable` solo se conserva con `failed`.
 */
export function parseNotificationMessage(value: unknown): NotificationMessage | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, channel, eventType, templateCode, templateVersion, recipient, status, retryable, attempts } = value;
  const { createdAt, sentAt, deliveredAt } = value;
  if (
    !isText(id) ||
    !isText(channel) ||
    !isText(eventType) ||
    !isText(templateCode) ||
    !isCount(templateVersion, 1) ||
    (recipient !== null && typeof recipient !== 'string') ||
    !isText(status) ||
    typeof retryable !== 'boolean' ||
    !isCount(attempts, 0) ||
    !isInstant(createdAt) ||
    !isInstantOrNull(sentAt) ||
    !isInstantOrNull(deliveredAt)
  ) {
    return null;
  }
  return {
    id,
    channel,
    eventType,
    templateCode,
    templateVersion,
    recipient: recipient !== null && isMaskedRecipient(recipient) ? recipient : null,
    status,
    retryable: retryable && status === 'failed',
    attempts,
    createdAt,
    sentAt,
    deliveredAt,
  };
}

/** Un crítico con `allowed: false` contradice §12.1: no hay lectura segura y se rechaza. */
function parseNotificationPreference(value: unknown): NotificationPreference | null {
  if (!isRecord(value)) {
    return null;
  }
  const { eventType, channel, allowed, critical } = value;
  if (!isText(eventType) || !isText(channel) || typeof allowed !== 'boolean' || typeof critical !== 'boolean') {
    return null;
  }
  return critical && !allowed ? null : { eventType, channel, allowed, critical };
}

export function parseNotificationPreferenceList(value: unknown): NotificationPreferenceList | null {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    return null;
  }
  const items = parseItems(value.items, parseNotificationPreference);
  return items && { items };
}
