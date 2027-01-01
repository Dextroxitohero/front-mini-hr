import { ApiError, apiClient, type ApiClient, type ApiResponse, type PaginatedResponse } from '@/shared/api';
import { safeMessageFor } from '@/shared/api/errors';
import { parseAuditEvent, parseItems } from './parse';
import type { AuditEvent, AuditEventListParams, AuditEventSortField } from './types';

export interface AuditRequestOptions {
  signal?: AbortSignal;
}

/**
 * Adaptador de datos de 12-audit (§13.2). Dos implementaciones con la misma forma: `createRestAuditApi` (Gateway) y
 * `createMockAuditApi` (`../mocks`), elegidas en `AuditApiProvider`. Ambas lanzan `ApiError` (§5). Permiso: `audit:read` en tenant
 * y `platform-audit:read` en plataforma. Sin persistencia (D-14), el servidor responde `503`.
 */
export interface AuditApi {
  /** `GET /api/v1/audit-events`, paginado por cursor (§6) y del más reciente al más antiguo. */
  listEvents(params?: AuditEventListParams, options?: AuditRequestOptions): Promise<PaginatedResponse<AuditEvent>>;
  /** `GET /api/v1/audit-events/{eventId}`. `NOT_FOUND` incluye los eventos fuera del ámbito de la sesión (§11.5). */
  getEvent(eventId: string, options?: AuditRequestOptions): Promise<AuditEvent>;
}

const EVENTS_PATH = '/audit-events';

/** El error no lleva el cuerpo recibido: podría traer valores que §13.1 prohíbe. */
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

export function createRestAuditApi(client: ApiClient = apiClient): AuditApi {
  return {
    async listEvents({ limit, cursor, sort, ...filters } = {}, { signal } = {}) {
      const { actorId, resourceType, resourceId, action, outcome, requestId, from, to } = filters;
      const response = await client.getPage<unknown, AuditEventSortField>(
        EVENTS_PATH,
        { limit, cursor, sort },
        { signal, query: { actorId, resourceType, resourceId, action, outcome, requestId, from, to } },
      );
      const { items, page } = response.data;
      return { items: validated(response, parseItems(items, parseAuditEvent)), page };
    },
    async getEvent(eventId, { signal } = {}) {
      // El id es opaco: se codifica para que nunca altere la ruta.
      const response = await client.get<unknown>(`${EVENTS_PATH}/${encodeURIComponent(eventId)}`, { signal });
      return validated(response, parseAuditEvent(response.data));
    },
  };
}
