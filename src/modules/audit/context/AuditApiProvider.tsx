import { useMemo, type ReactNode } from 'react';
import { apiClient } from '@/shared/api';
import { useSession } from '@/shared/auth';
import { createRestAuditApi, type AuditApi } from '../api/audit-api';
import { AUDIT_DATA_SOURCE, AUDIT_MOCK_LATENCY_MS, type AuditDataSource } from '../api/data-source';
import { AuditApiContext } from './audit-api-context';
import { AVAILABLE_MOCK_AUDIT_API } from './mock-availability';

export interface AuditApiProviderProps {
  children: ReactNode;
  /** Adaptador explícito (pruebas). Si falta, se elige según `source`. */
  api?: AuditApi;
  /** Por defecto `AUDIT_DATA_SOURCE`. En production se ignora y siempre es REST. */
  source?: AuditDataSource;
}

/** Provee el adaptador de 12-audit a las rutas del módulo. */
export function AuditApiProvider({ children, api, source = AUDIT_DATA_SOURCE }: AuditApiProviderProps) {
  const { session } = useSession();
  const value = useMemo<AuditApi>(() => {
    if (api) {
      return api;
    }
    const createMock = AVAILABLE_MOCK_AUDIT_API;
    if (source === 'real' || createMock === null) {
      return createRestAuditApi(apiClient);
    }
    return createMock({ session, latencyMs: AUDIT_MOCK_LATENCY_MS });
  }, [api, source, session]);
  return <AuditApiContext.Provider value={value}>{children}</AuditApiContext.Provider>;
}
