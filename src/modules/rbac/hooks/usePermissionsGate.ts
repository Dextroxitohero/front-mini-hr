import { safeMessageFor } from '@/shared/api/errors';
import { toApiError } from '@/shared/api/query';
import { useEffectivePermissionsState } from '@/shared/auth';
import type { AuthorizationContext } from '../api/types';
import { useEffectivePermissions } from './useEffectivePermissions';

export type PermissionsGate =
  | { status: 'pending' }
  /** `requestId` falta si la petición respondió, pero con una respuesta mal formada. */
  | { status: 'error'; description: string; requestId?: string; retry: () => void }
  | { status: 'success'; context: AuthorizationContext };

/**
 * Estado de los permisos efectivos para una pantalla. Sigue el mismo criterio que `usePermission`/`<Can>`
 * (`useEffectivePermissionsState`), no el de la consulta: con datos invalidados o mal formados la consulta tiene `data`,
 * pero los permisos aún no se conocen. Solo con `success` un permiso ausente significa «No tienes permiso».
 */
export function usePermissionsGate(): PermissionsGate {
  const query = useEffectivePermissions();
  const { status } = useEffectivePermissionsState();
  if (status === 'error' || query.isError) {
    const error = query.isError ? toApiError(query.error) : undefined;
    return {
      status: 'error',
      description: error?.message ?? safeMessageFor('INVALID_RESPONSE'),
      requestId: error?.requestId,
      retry: () => void query.refetch(),
    };
  }
  return status === 'pending' || query.isPending ? { status: 'pending' } : { status, context: query.data };
}
