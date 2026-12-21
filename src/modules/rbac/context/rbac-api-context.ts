import { createContext, useContext } from 'react';
import type { RbacApi } from '../api/rbac-api';

export const RbacApiContext = createContext<RbacApi | null>(null);

/** Adaptador de datos de 05-rbac del `RbacApiProvider` más cercano. */
export function useRbacApi(): RbacApi {
  const api = useContext(RbacApiContext);
  if (!api) {
    throw new Error('useRbacApi debe usarse dentro de <RbacApiProvider>.');
  }
  return api;
}
