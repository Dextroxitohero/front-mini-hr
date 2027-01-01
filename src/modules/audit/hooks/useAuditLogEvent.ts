import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionIdentity } from '@/modules/rbac';
import { toApiError } from '@/shared/api/query';
import { auditDetailKey } from '../api/query-keys';
import type { AuditEvent } from '../api/types';
import { useAuditApi } from '../context/audit-api-context';
import {
  blankQuery,
  dropEvents,
  isAccessLostError,
  isForbiddenError,
  isNotFoundError,
  retryUnlessAccessLost,
} from './audit-cache';
import { useAuditTenantId } from './useAuditTenantId';

/** El servidor devolvió un evento de otro ámbito: no entra en la caché y se trata como un `404`. */
const OUT_OF_SCOPE = 'out-of-scope';

/**
 * Detalle de un evento (`GET /audit-events/{eventId}`, §13.2). Un `403` o un `401` borran todos los eventos en caché, como en la
 * lista; un `404` borra solo este. Móntalo solo con el permiso de lectura confirmado (`AuditReadGate`).
 */
export function useAuditLogEvent(eventId: string) {
  const api = useAuditApi();
  const identity = useSessionIdentity();
  const tenantId = useAuditTenantId();
  const queryClient = useQueryClient();
  const queryKey = auditDetailKey(eventId, identity);
  const query = useQuery<AuditEvent | typeof OUT_OF_SCOPE | null>({
    queryKey,
    queryFn: async ({ signal }) => {
      try {
        const event = await api.getEvent(eventId, { signal });
        return event.tenantId === tenantId ? event : OUT_OF_SCOPE;
      } catch (raw) {
        const error = toApiError(raw);
        if (isAccessLostError(error)) {
          dropEvents(queryClient, queryKey, null);
        } else if (isNotFoundError(error)) {
          blankQuery(queryClient, queryKey, null);
        }
        throw raw;
      }
    },
    staleTime: 0,
    retry: retryUnlessAccessLost(queryClient),
  });
  const error = query.error ? toApiError(query.error) : null;
  // `null` es un borrado cuya petición se canceló antes de asentarse el error.
  const isCleared = query.data === null;
  return {
    event: query.data && query.data !== OUT_OF_SCOPE ? query.data : undefined,
    error,
    isFetching: query.isFetching,
    isPending: query.isPending || (isCleared && query.isFetching),
    isForbidden: error ? isForbiddenError(error) : isCleared && !query.isFetching,
    isNotFound: error ? isNotFoundError(error) : query.data === OUT_OF_SCOPE,
    refetch: query.refetch,
  };
}
