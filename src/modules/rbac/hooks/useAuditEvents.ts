import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { cursorQueryOptions, flattenPages } from '@/shared/api/query';
import { auditEventKeys } from '../api/query-keys';
import { useRbacApi } from '../context/rbac-api-context';
import { useSessionIdentity } from './useSessionIdentity';

export const AUDIT_PAGE_SIZE = 20;

const FILTERS = { resourceType: 'role' } as const;

/**
 * Eventos de auditoría de roles (`GET /audit-events?resourceType=role`, §6), paginados por cursor. La identidad de sesión
 * forma parte de la key. Siempre se revalida al montar: la auditoría se consulta justo después de un cambio.
 *
 * `tenantId` es el de la sesión. El backend ya filtra por tenant; aquí se descarta además cualquier evento de otro, como
 * defensa en profundidad. Móntalo solo con `audit:read` confirmado: el hook pide la lista en cuanto se monta.
 */
export function useAuditEvents(tenantId: string) {
  const api = useRbacApi();
  const identity = useSessionIdentity();
  const query = useInfiniteQuery({
    ...cursorQueryOptions({
      queryKey: auditEventKeys.list({ ...FILTERS, identity }),
      limit: AUDIT_PAGE_SIZE,
      fetchPage: (pagination, { signal }) => api.listAuditEvents({ ...FILTERS, ...pagination }, { signal }),
    }),
    staleTime: 0,
  });
  const { data } = query;
  const events = useMemo(() => flattenPages(data).filter((event) => event.tenantId === tenantId), [data, tenantId]);
  return { ...query, events };
}
