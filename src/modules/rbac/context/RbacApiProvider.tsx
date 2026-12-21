import { useMemo, type ReactNode } from 'react';
import { apiClient } from '@/shared/api';
import { useSession } from '@/shared/auth';
import { RBAC_DATA_SOURCE, RBAC_MOCK_LATENCY_MS, type RbacDataSource } from '../api/data-source';
import { createRestRbacApi, type RbacApi } from '../api/rbac-api';
import { createMockRbacApi } from '../mocks/mock-rbac-api';
import { RbacApiContext } from './rbac-api-context';

export interface RbacApiProviderProps {
  children: ReactNode;
  /** Adaptador explícito (pruebas). Si falta, se elige según `source`. */
  api?: RbacApi;
  /** Por defecto `RBAC_DATA_SOURCE` (`'mock'` hasta BE-05). */
  source?: RbacDataSource;
}

/**
 * Provee el adaptador de 05-rbac. En modo mock lo deriva de la sesión mock actual; como el
 * QueryClient es uno por identidad (FE-01-005), el cambio de sesión no mezcla cachés.
 */
export function RbacApiProvider({ children, api, source = RBAC_DATA_SOURCE }: RbacApiProviderProps) {
  const { session } = useSession();
  const value = useMemo<RbacApi>(() => {
    if (api) {
      return api;
    }
    return source === 'real'
      ? createRestRbacApi(apiClient)
      : createMockRbacApi({ session, latencyMs: RBAC_MOCK_LATENCY_MS });
  }, [api, source, session]);
  return <RbacApiContext.Provider value={value}>{children}</RbacApiContext.Provider>;
}
