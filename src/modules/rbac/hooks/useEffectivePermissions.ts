import { useQuery } from '@tanstack/react-query';
import { effectivePermissionsKey } from '../api/query-keys';
import type { RbacApi } from '../api/rbac-api';
import { useRbacApi } from '../context/rbac-api-context';
import { useSessionIdentity } from './useSessionIdentity';

/**
 * Consulta única de `GET /permissions/effective`, compartida por `useEffectivePermissions` y por `usePermission`/`<Can>`.
 * La identidad de sesión forma parte de la key: los permisos de una identidad nunca se aplican a otra, ni siquiera
 * si compartieran `QueryClient` (la app ya crea uno por identidad). `effectivePermissionsKey` sigue invalidándolos.
 */
export function effectivePermissionsQuery(api: RbacApi, identity: string) {
  return {
    queryKey: [...effectivePermissionsKey, identity],
    queryFn: ({ signal }: { signal: AbortSignal }) => api.getEffectivePermissions({ signal }),
  };
}

/**
 * Consulta del contexto de autorización efectivo (`GET /permissions/effective`), para sus estados de carga y error.
 * Para decidir si se ofrece una acción usa `usePermission` o `<Can>` de `@/shared/auth`. **Solo UX**: cada petición la
 * vuelve a autorizar el backend (spec regla 1).
 */
export function useEffectivePermissions() {
  const api = useRbacApi();
  const identity = useSessionIdentity();
  return useQuery(effectivePermissionsQuery(api, identity));
}
