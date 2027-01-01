import { createContext, useContext } from 'react';
import type { AuditApi } from '../api/audit-api';

export const AuditApiContext = createContext<AuditApi | null>(null);

/** Adaptador de datos del `AuditApiProvider` más cercano. */
export function useAuditApi(): AuditApi {
  const api = useContext(AuditApiContext);
  if (!api) {
    throw new Error('useAuditApi debe usarse dentro de <AuditApiProvider>.');
  }
  return api;
}
