import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ApiError, generateRequestId } from '@/shared/api';
import { toApiError } from '@/shared/api/query';
import { ROLE_ASSIGNMENT_ERROR_MESSAGES } from '../components/role-assignment-model';
import { effectivePermissionsKey, roleAssignmentKeys, roleKeys } from '../api/query-keys';
import type { Role, RoleAssignmentInput } from '../api/types';
import { useRbacApi } from '../context/rbac-api-context';

/** Roles asignados a una membresía (`GET /role-assignments?membershipId=`). Siempre se revalida al montar. */
export function useRoleAssignments(membershipId: string, { enabled = true }: { enabled?: boolean } = {}) {
  const api = useRbacApi();
  return useQuery({
    queryKey: roleAssignmentKeys.list({ membershipId }),
    queryFn: ({ signal }) => api.listRoleAssignments(membershipId, { signal }),
    enabled,
    staleTime: 0,
  });
}

/** Las asignaciones de la membresía y los permisos efectivos (el actor puede ser esa membresía). */
async function invalidateAssignments(queryClient: QueryClient, membershipId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: roleAssignmentKeys.list({ membershipId }) }),
    queryClient.invalidateQueries({ queryKey: effectivePermissionsKey }),
  ]);
}

/** Tras un rechazo del servidor lo que mostraba la UI estaba desactualizado: se refresca, sin esperar. */
function refreshAfterRejection(queryClient: QueryClient, error: unknown, membershipId: string): void {
  switch (toApiError(error).code) {
    case 'RBAC_PRIVILEGE_ESCALATION':
      void queryClient.invalidateQueries({ queryKey: effectivePermissionsKey });
      void queryClient.invalidateQueries({ queryKey: roleKeys.details() });
      break;
    case 'NOT_FOUND':
    case 'RBAC_SCOPE_MISMATCH':
      void queryClient.invalidateQueries({ queryKey: roleKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: roleAssignmentKeys.list({ membershipId }) });
      break;
    case 'FORBIDDEN':
      void queryClient.invalidateQueries({ queryKey: effectivePermissionsKey });
      break;
  }
}

export interface AssignRoleVariables {
  membershipId: string;
  role: Pick<Role, 'id' | 'scope'>;
}

/**
 * `POST /role-assignments` (`role-assignments:create`). Idempotente: un `200` (ya asignado) es éxito. Un rol de
 * plataforma se rechaza **sin llamar al adaptador** (regla 2), con el mismo código que daría el backend.
 * Sin actualización optimista ni toast global: el panel muestra el error con folio.
 */
export function useAssignRole() {
  const api = useRbacApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [...roleAssignmentKeys.all, 'assign'],
    mutationFn: async ({ membershipId, role }: AssignRoleVariables) => {
      if (role.scope !== 'tenant') {
        const requestId = generateRequestId();
        throw new ApiError({
          status: 0,
          code: 'RBAC_SCOPE_MISMATCH',
          message: ROLE_ASSIGNMENT_ERROR_MESSAGES.RBAC_SCOPE_MISMATCH,
          requestId,
          requestIdSource: 'client',
          clientRequestId: requestId,
          isClientError: true,
        });
      }
      return api.createRoleAssignment({ membershipId, roleId: role.id });
    },
    meta: { errorToast: false },
    onSuccess: (_assignment, { membershipId }) => invalidateAssignments(queryClient, membershipId),
    onError: (error, { membershipId }) => refreshAfterRejection(queryClient, error, membershipId),
  });
}

/**
 * `DELETE /role-assignments/{membershipId}/{roleId}` (`role-assignments:delete`), idempotente. Sin actualización
 * optimista: el rol solo desaparece cuando el servidor confirma (`RBAC_LAST_ADMIN` lo deja como estaba).
 */
export function useRevokeRole() {
  const api = useRbacApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [...roleAssignmentKeys.all, 'revoke'],
    mutationFn: (input: RoleAssignmentInput) => api.deleteRoleAssignment(input),
    meta: { errorToast: false },
    onSuccess: (_result, { membershipId }) => invalidateAssignments(queryClient, membershipId),
    onError: (error, { membershipId }) => refreshAfterRejection(queryClient, error, membershipId),
  });
}
