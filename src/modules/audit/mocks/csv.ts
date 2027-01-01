import type { AuditEvent } from '../api/types';

const COLUMNS: readonly [string, (event: AuditEvent) => string | null][] = [
  ['occurredAt', ({ occurredAt }) => occurredAt],
  ['actorType', ({ actor }) => actor.type],
  ['actorId', ({ actor }) => actor.id],
  ['action', ({ action }) => action],
  ['resourceType', ({ resourceType }) => resourceType],
  ['resourceId', ({ resourceId }) => resourceId],
  ['tenantId', ({ tenantId }) => tenantId],
  ['companyId', ({ companyId }) => companyId],
  ['requestId', ({ requestId }) => requestId],
  ['outcome', ({ outcome }) => outcome],
  ['reason', ({ reason }) => reason],
  ['changes', ({ changes }) => changes.map(({ field, change }) => `${field}:${change}`).join(';')],
];

/** Prefijo `'` contra la inyección de fórmulas (§13.2) y, si hace falta, comillas (RFC 4180). */
function cell(value: string | null): string {
  const safe = value === null ? '' : value.replace(/^(?=[=+\-@\t\r])/, "'");
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** CSV de `GET /audit-events/export` (§13.2), con las columnas del contrato. */
export function toAuditCsv(events: readonly AuditEvent[]): string {
  const lines = [COLUMNS.map(([name]) => name), ...events.map((event) => COLUMNS.map(([, read]) => cell(read(event))))];
  return lines.map((line) => `${line.join(',')}\r\n`).join('');
}
