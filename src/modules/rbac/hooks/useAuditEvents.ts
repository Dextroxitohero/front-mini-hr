import { useMemo } from 'react';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { ApiError, PaginatedResponse } from '@/shared/api';
import { cursorQueryOptions, flattenPages, toApiError } from '@/shared/api/query';
import { auditEventKeys } from '../api/query-keys';
import type { AuditEvent } from '../api/types';
import { useRbacApi } from '../context/rbac-api-context';
import { useSessionIdentity } from './useSessionIdentity';

export const AUDIT_PAGE_SIZE = 20;

const FILTERS = { resourceType: 'role' } as const;

const NO_PAGES: InfiniteData<PaginatedResponse<AuditEvent>> = { pages: [], pageParams: [] };

/** `403` por estado o por código: un `403` con otro `code` deniega igual. */
export function isForbiddenError(error: ApiError): boolean {
  return error.status === 403 || error.code === 'FORBIDDEN';
}

/** Eventos del tenant en las páginas cargadas. Si el backend repite un `id` entre páginas, queda la primera aparición. */
export function auditEventsOf(data: InfiniteData<PaginatedResponse<AuditEvent>> | undefined, tenantId: string): AuditEvent[] {
  const seen = new Set<string>();
  return flattenPages(data).filter((event) => {
    if (event.tenantId !== tenantId || seen.has(event.id)) {
      return false;
    }
    seen.add(event.id);
    return true;
  });
}

/**
 * Eventos de auditoría de roles (`GET /audit-events?resourceType=role`, §6), paginados por cursor. La identidad de sesión
 * forma parte de la key. Siempre se revalida al montar: la auditoría se consulta justo después de un cambio.
 *
 * `tenantId` es el de la sesión. El backend ya filtra por tenant; aquí se descarta además cualquier evento de otro, como
 * defensa en profundidad.
 *
 * Un `403` borra de la caché las páginas ya cargadas: ni un error posterior ni una cancelación las recuperan, solo una
 * respuesta correcta. Tampoco se reintenta, sea cual sea su status.
 *
 * Móntalo solo con `audit:read` confirmado: el hook pide la lista en cuanto se monta.
 */
export function useAuditEvents(tenantId: string) {
  const api = useRbacApi();
  const identity = useSessionIdentity();
  const queryClient = useQueryClient();
  const queryKey = auditEventKeys.list({ ...FILTERS, identity });
  const defaultRetry = queryClient.getDefaultOptions().queries?.retry;
  const query = useInfiniteQuery({
    ...cursorQueryOptions({
      queryKey,
      limit: AUDIT_PAGE_SIZE,
      fetchPage: async (pagination, { signal }) => {
        try {
          return await api.listAuditEvents({ ...FILTERS, ...pagination }, { signal });
        } catch (error) {
          if (isForbiddenError(toApiError(error))) {
            // Aquí y no en un efecto: el borrado no depende de que la vista siga montada. `removeQueries` dejaría la vista
            // sin el error y `resetQueries` volvería a pedir la lista.
            const cached = queryClient.getQueryCache().find({ queryKey, exact: true });
            if (cached) {
              // TanStack Query guarda el estado previo a la petición y lo restaura si se cancela con `revert`. `setState` no
              // toca esa copia; `setQueryData` sí, así que una cancelación deja cero páginas en vez de las borradas.
              queryClient.setQueryData(queryKey, NO_PAGES, { updatedAt: 0 });
              cached.setState({ data: undefined, dataUpdatedAt: 0, error: null, status: 'pending' });
            }
          }
          throw error;
        }
      },
    }),
    staleTime: 0,
    // La política del cliente, salvo para un rechazo por permisos.
    retry: (failureCount, error) =>
      !isForbiddenError(toApiError(error)) && typeof defaultRetry === 'function' && defaultRetry(failureCount, error),
  });
  // Una respuesta correcta trae al menos una página: cero es un `403` cuya petición se canceló antes de asentarse el error.
  const isCleared = query.data?.pages.length === 0;
  const data = isCleared ? undefined : query.data;
  const events = useMemo(() => auditEventsOf(data, tenantId), [data, tenantId]);
  return {
    ...query,
    data,
    events,
    isPending: query.isPending || (isCleared && query.isFetching),
    isForbidden: query.error ? isForbiddenError(toApiError(query.error)) : isCleared && !query.isFetching,
  };
}
