/**
 * Validación en tiempo de ejecución de las respuestas de §13. Devuelven `null` si la forma no es válida y copian solo los campos
 * del contrato: un valor anterior o nuevo que llegara de más no entra en la caché ni en la UI.
 */
import { parseInstant } from '@/shared/datetime';
import { AUDIT_CHANGE_KINDS, type AuditChange, type AuditEvent } from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || isText(value);
}

function isInstant(value: unknown): value is string {
  try {
    parseInstant(value);
    return true;
  } catch {
    return false;
  }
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

function parseChange(value: unknown): AuditChange | null {
  if (!isRecord(value) || !isText(value.field) || !isText(value.change)) {
    return null;
  }
  return { field: value.field, change: AUDIT_CHANGE_KINDS.find((kind) => kind === value.change) ?? 'unknown' };
}

/** `reason` puede faltar (§13.1: solo con `denied`) y fuera de `denied` se descarta. */
export function parseAuditEvent(value: unknown): AuditEvent | null {
  if (!isRecord(value) || !isRecord(value.actor) || !Array.isArray(value.changes)) {
    return null;
  }
  const { id, occurredAt, action, resourceType, resourceId, tenantId, companyId, requestId, outcome, reason = null } = value;
  const { type: actorType, id: actorId } = value.actor;
  const changes = parseItems(value.changes, parseChange);
  if (
    !isText(id) ||
    !isInstant(occurredAt) ||
    !isText(actorType) ||
    !isTextOrNull(actorId) ||
    !isText(action) ||
    !isText(resourceType) ||
    !isTextOrNull(resourceId) ||
    !isTextOrNull(tenantId) ||
    !isTextOrNull(companyId) ||
    !isTextOrNull(requestId) ||
    !isText(outcome) ||
    !isTextOrNull(reason) ||
    changes === null
  ) {
    return null;
  }
  return {
    id,
    occurredAt,
    actor: { type: actorType, id: actorId },
    action,
    resourceType,
    resourceId,
    tenantId,
    companyId,
    requestId,
    outcome,
    reason: outcome === 'denied' ? reason : null,
    changes,
  };
}
