import { useMemo } from 'react';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useSessionIdentity } from '@/modules/rbac';
import type { PaginatedResponse } from '@/shared/api';
import { cursorQueryOptions, flattenPages, toApiError } from '@/shared/api/query';
import { auditListKey } from '../api/query-keys';
import type { AuditEvent, AuditEventFilters } from '../api/types';
import { useAuditApi } from '../context/audit-api-context';
import { dropEvents, isAccessLostError, isForbiddenError, retryUnlessAccessLost } from './audit-cache';
import { useAuditTenantId } from './useAuditTenantId';

export const AUDIT_LOG_PAGE_SIZE = 20;

type Pages = InfiniteData<PaginatedResponse<AuditEvent>>;

const NO_PAGES: Pages = { pages: [], pageParams: [] };

/**
 * Eventos del ámbito de la sesión en las páginas cargadas. El backend ya filtra; descartar aquí los de otro tenant es defensa en
 * profundidad. Si se repite un `id` entre páginas, queda la primera aparición.
 */
function eventsOf(data: Pages | undefined, tenantId: string | null | undefined): AuditEvent[] {
  const byId = new Map<string, AuditEvent>();
  for (const event of flattenPages(data)) {
    if (event.tenantId === tenantId && !byId.has(event.id)) {
      byId.set(event.id, event);
    }
  }
  return [...byId.values()];
}

/**
 * Bitácora (`GET /audit-events`, §13.2), paginada por cursor. Los filtros y la identidad de sesión forman la key: cambiar un filtro
 * empieza por la primera página. Siempre se revalida al montar.
 *
 * Un `403` o un `401` borran de la caché todos los eventos ya cargados: solo una respuesta correcta los devuelve.
 *
 * Móntalo solo con el permiso de lectura confirmado (`AuditReadGate`): pide la lista en cuanto se monta.
 */
export function useAuditLog(filters: AuditEventFilters) {
  const api = useAuditApi();
  const identity = useSessionIdentity();
  const tenantId = useAuditTenantId();
  const queryClient = useQueryClient();
  const queryKey = auditListKey({ ...filters }, identity);
  const query = useInfiniteQuery({
    ...cursorQueryOptions({
      queryKey,
      limit: AUDIT_LOG_PAGE_SIZE,
      fetchPage: async (pagination, { signal }) => {
        try {
          return await api.listEvents({ ...filters, ...pagination }, { signal });
        } catch (error) {
          // Aquí y no en un efecto: el borrado no depende de que la vista siga montada.
          if (isAccessLostError(toApiError(error))) {
            dropEvents(queryClient, queryKey, NO_PAGES);
          }
          throw error;
        }
      },
    }),
    staleTime: 0,
    retry: retryUnlessAccessLost(queryClient),
  });
  // Una respuesta correcta trae al menos una página: cero es un borrado cuya petición se canceló antes de asentarse el error.
  const isCleared = query.data?.pages.length === 0;
  const data = isCleared ? undefined : query.data;
  const events = useMemo(() => eventsOf(data, tenantId), [data, tenantId]);
  return {
    ...query,
    data,
    events,
    countEvents: (pages: Pages) => eventsOf(pages, tenantId).length,
    isPending: query.isPending || (isCleared && query.isFetching),
    isForbidden: query.error ? isForbiddenError(toApiError(query.error)) : isCleared && !query.isFetching,
  };
}
