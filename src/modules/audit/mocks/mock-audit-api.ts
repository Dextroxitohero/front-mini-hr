/**
 * Adaptador mock de 12-audit: emula en memoria el backend de §13 para la sesión mock. Igual que el backend, autoriza, aísla por
 * ámbito, valida los filtros y responde con `ApiError` (§5). Provisional hasta BE-12-006 / ADR-004.
 */
import {
  ApiError,
  PAGINATION_DEFAULT_LIMIT,
  PAGINATION_MAX_LIMIT,
  generateRequestId,
  type ApiErrorCode,
  type ErrorDetail,
} from '@/shared/api';
import { safeMessageFor } from '@/shared/api/errors';
import type { Session } from '@/shared/auth';
import type { AuditApi, AuditRequestOptions } from '../api/audit-api';
import {
  AUDIT_ACTIONS,
  AUDIT_DEFAULT_RANGE_DAYS,
  AUDIT_MAX_RANGE_DAYS,
  AUDIT_OUTCOMES,
  AUDIT_RESOURCE_ID_MAX_LENGTH,
  AUDIT_RESOURCE_TYPES,
  isAuditFilterId,
  type AuditEvent,
  type AuditEventListParams,
} from '../api/types';
import { toAuditCsv } from './csv';
import { buildMockAuditEvents } from './fixtures';

export interface AuditMockFailure {
  status: number;
  code: ApiErrorCode;
  details?: ErrorDetail[];
}

export interface MockAuditApiOptions {
  /** Sesión mock activa; `null` → `401 UNAUTHENTICATED`. */
  session: Session | null;
  /** Latencia simulada en ms (0 = inmediata). Respeta `AbortSignal`. */
  latencyMs?: number;
  now?: () => Date;
  /** De cualquier ámbito: el adaptador solo expone los de la sesión. */
  events?: readonly AuditEvent[];
  /** Fuerza un error en una o varias operaciones. */
  failures?: Partial<Record<keyof AuditApi, AuditMockFailure>>;
}

const CURSOR_PREFIX = 'mock-audit-cursor:';
const DAY_MS = 86_400_000;
const EXPORT_MAX_ROWS = 10_000;

function mockError({ status, code, details }: AuditMockFailure): ApiError {
  const requestId = generateRequestId();
  return new ApiError({
    status,
    code,
    message: safeMessageFor(code),
    details,
    requestId,
    requestIdSource: 'body',
    clientRequestId: requestId,
  });
}

const invalid = (field: string, issue = 'invalid') =>
  mockError({ status: 400, code: 'VALIDATION_FAILED', details: [{ field, issue }] });

async function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (!signal?.aborted && ms > 0) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal?.addEventListener('abort', done, { once: true });
    });
  }
  if (signal?.aborted) {
    const requestId = generateRequestId();
    throw new ApiError({
      status: 0,
      code: 'ABORTED',
      message: safeMessageFor('ABORTED'),
      requestId,
      requestIdSource: 'client',
      clientRequestId: requestId,
      isClientError: true,
    });
  }
}

function readOffset(cursor: string | undefined): number {
  if (cursor === undefined) {
    return 0;
  }
  const offset = cursor.startsWith(CURSOR_PREFIX) ? Number(cursor.slice(CURSOR_PREFIX.length)) : Number.NaN;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw invalid('cursor');
  }
  return offset;
}

/** `from` inclusivo y `to` exclusivo. Sin `to`, hasta ahora; sin `from`, los 30 días anteriores a `to`. */
function readRange({ from, to }: AuditEventListParams, now: Date): { start: number; end: number } {
  const end = to === undefined ? now.getTime() : Date.parse(to);
  const start = from === undefined ? end - AUDIT_DEFAULT_RANGE_DAYS * DAY_MS : Date.parse(from);
  if (Number.isNaN(end)) {
    throw invalid('to');
  }
  if (Number.isNaN(start) || start >= end) {
    throw invalid('from');
  }
  if (end - start > AUDIT_MAX_RANGE_DAYS * DAY_MS) {
    throw invalid('from', 'out_of_range');
  }
  return { start, end };
}

function checkFilters(params: AuditEventListParams): void {
  const catalogs = { action: AUDIT_ACTIONS, resourceType: AUDIT_RESOURCE_TYPES, outcome: AUDIT_OUTCOMES } as const;
  for (const [field, known] of Object.entries(catalogs)) {
    const value = params[field as keyof typeof catalogs];
    if (value !== undefined && !(known as readonly string[]).includes(value)) {
      throw invalid(field);
    }
  }
  for (const field of ['actorId', 'resourceId', 'requestId'] as const) {
    const value = params[field];
    if (value !== undefined && !isAuditFilterId(value, field === 'resourceId' ? AUDIT_RESOURCE_ID_MAX_LENGTH : undefined)) {
      throw invalid(field);
    }
  }
}

const copy = (event: AuditEvent): AuditEvent => ({
  ...event,
  actor: { ...event.actor },
  changes: event.changes.map((change) => ({ ...change })),
});

export function createMockAuditApi({
  session,
  latencyMs = 0,
  now = () => new Date(),
  events: initialEvents = buildMockAuditEvents(now()),
  failures = {},
}: MockAuditApiOptions): AuditApi {
  let events = initialEvents;

  /** Eventos del ámbito de la sesión (spec regla 6): los de su tenant, o los de plataforma (`tenantId: null`). */
  async function begin(operation: keyof AuditApi, { signal }: AuditRequestOptions): Promise<AuditEvent[]> {
    await wait(latencyMs, signal);
    const failure = failures[operation];
    if (failure) {
      throw mockError(failure);
    }
    if (!session) {
      throw mockError({ status: 401, code: 'UNAUTHENTICATED' });
    }
    const isPlatform = session.scope === 'platform' && session.roles.includes('superadmin');
    const isTenant = session.scope === 'tenant' && session.tenantId !== null && session.roles.includes('tenant_admin');
    if (!isPlatform && !isTenant) {
      throw mockError({ status: 403, code: 'FORBIDDEN' });
    }
    return events.filter(({ tenantId }) => tenantId === (isPlatform ? null : session.tenantId));
  }

  /** Los de `visible` que cumplen los filtros, ya validados, en el orden pedido. */
  function search(visible: readonly AuditEvent[], params: AuditEventListParams): AuditEvent[] {
    checkFilters(params);
    const { actorId, resourceType, resourceId, action, outcome, requestId, sort = '-occurredAt' } = params;
    const { start, end } = readRange(params, now());
    const wanted = { resourceType, resourceId, action, outcome, requestId };
    const direction = sort === 'occurredAt' ? 1 : -1;
    return visible
      .filter((event) => {
        const time = Date.parse(event.occurredAt);
        return (
          time >= start &&
          time < end &&
          (actorId === undefined || event.actor.id === actorId) &&
          Object.entries(wanted).every(([field, value]) => value === undefined || event[field as keyof typeof wanted] === value)
        );
      })
      .sort((a, b) => direction * (a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id)));
  }

  return {
    async listEvents(params = {}, options = {}) {
      const visible = await begin('listEvents', options);
      const { limit = PAGINATION_DEFAULT_LIMIT, cursor } = params;
      if (!Number.isInteger(limit) || limit < 1 || limit > PAGINATION_MAX_LIMIT) {
        throw invalid('limit', 'out_of_range');
      }
      const offset = readOffset(cursor);
      const found = search(visible, params);
      const next = offset + limit;
      const hasMore = next < found.length;
      return {
        items: found.slice(offset, next).map(copy),
        page: { limit, hasMore, nextCursor: hasMore ? `${CURSOR_PREFIX}${next}` : null },
      };
    },
    async getEvent(eventId, options = {}) {
      const found = (await begin('getEvent', options)).find(({ id }) => id === eventId);
      if (!found) {
        throw mockError({ status: 404, code: 'NOT_FOUND' });
      }
      return copy(found);
    },
    async exportEvents(filters = {}, options = {}) {
      const found = search(await begin('exportEvents', options), filters);
      if (found.length > EXPORT_MAX_ROWS) {
        throw mockError({
          status: 422,
          code: 'AUDIT_EXPORT_TOO_LARGE',
          details: [{ field: 'query', issue: 'too_long', limit: EXPORT_MAX_ROWS }],
        });
      }
      // La exportación también se audita (spec regla 7), con los nombres de los filtros y sin sus valores.
      const { scope, userId, tenantId } = session!;
      const requestId = generateRequestId();
      const names = Object.entries(filters).flatMap(([name, value]) => (value === undefined ? [] : [name]));
      events = [
        ...events,
        {
          id: `mock-audit-export-${requestId}`,
          occurredAt: now().toISOString(),
          actor: { type: scope === 'platform' ? 'platform' : 'user', id: userId },
          action: 'audit-export.create',
          resourceType: 'audit-export',
          resourceId: null,
          tenantId,
          companyId: null,
          requestId,
          outcome: 'succeeded',
          reason: null,
          changes: names.map((field) => ({ field, change: 'set' })),
        },
      ];
      return toAuditCsv(found);
    },
  };
}
