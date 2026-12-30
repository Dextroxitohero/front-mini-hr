import { useMemo, type ReactNode } from 'react';
import { apiClient } from '@/shared/api';
import { EffectivePermissionsSourceContext, useSession } from '@/shared/auth';
import { RBAC_DATA_SOURCE, RBAC_MOCK_LATENCY_MS, type RbacDataSource } from '../api/data-source';
import { createRestRbacApi, type RbacApi } from '../api/rbac-api';
import { effectivePermissionsQuery } from '../hooks/useEffectivePermissions';
import { useSessionIdentity } from '../hooks/useSessionIdentity';
import { MembershipOptionsContext, type MembershipOption } from './membership-options-context';
import { AVAILABLE_MOCK_MEMBERSHIPS, AVAILABLE_MOCK_RBAC_API } from './mock-availability';
import { RbacApiContext } from './rbac-api-context';

export interface RbacApiProviderProps {
  children: ReactNode;
  /** Adaptador explícito (pruebas). Si falta, se elige según `source`. */
  api?: RbacApi;
  /** Por defecto `RBAC_DATA_SOURCE` (`'mock'` hasta BE-05). Ignorado en production. */
  source?: RbacDataSource;
  /** Membresías elegibles en `RolesPage`. Por defecto las del mock, y ninguna con el adaptador real o explícito. */
  memberships?: readonly MembershipOption[];
}

const NO_MEMBERSHIPS: readonly MembershipOption[] = [];

/**
 * Provee el adaptador de 05-rbac y, con él, los permisos efectivos de `usePermission`/`<Can>`. En modo mock lo deriva de la sesión mock actual; como el
 * QueryClient es uno por identidad (FE-01-005), el cambio de sesión no mezcla cachés.
 *
 * En un build de production el mock no existe en el bundle (`AVAILABLE_MOCK_RBAC_API === null`): se usa
 * siempre el adaptador REST, de modo que nunca se muestran datos ficticios como reales.
 */
export function RbacApiProvider({ children, api, source = RBAC_DATA_SOURCE, memberships }: RbacApiProviderProps) {
  const { session } = useSession();
  const value = useMemo<RbacApi>(() => {
    if (api) {
      return api;
    }
    const createMock = AVAILABLE_MOCK_RBAC_API;
    if (source === 'real' || createMock === null) {
      return createRestRbacApi(apiClient);
    }
    return createMock({ session, latencyMs: RBAC_MOCK_LATENCY_MS });
  }, [api, source, session]);
  const identity = useSessionIdentity();
  const permissionsSource = useMemo(() => effectivePermissionsQuery(value, identity), [value, identity]);
  // Solo se ofrecen membresías ficticias cuando también lo es el adaptador: nunca se consultan contra el Gateway.
  const usesMock = !api && source !== 'real' && AVAILABLE_MOCK_RBAC_API !== null;
  const options = useMemo<readonly MembershipOption[]>(
    () => memberships ?? (usesMock ? (AVAILABLE_MOCK_MEMBERSHIPS?.(session) ?? NO_MEMBERSHIPS) : NO_MEMBERSHIPS),
    [memberships, usesMock, session],
  );
  return (
    <RbacApiContext.Provider value={value}>
      <EffectivePermissionsSourceContext.Provider value={permissionsSource}>
        <MembershipOptionsContext.Provider value={options}>{children}</MembershipOptionsContext.Provider>
      </EffectivePermissionsSourceContext.Provider>
    </RbacApiContext.Provider>
  );
}
