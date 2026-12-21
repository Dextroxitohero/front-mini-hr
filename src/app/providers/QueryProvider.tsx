import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { createQueryClient, type UnauthenticatedHandler } from '@/shared/api/query';

export interface QueryProviderProps {
  children: ReactNode;
  /** Cliente ya creado (pruebas). Si falta, se crea uno por montaje con `createQueryClient()`. */
  client?: QueryClient;
  /** Punto de extensión 401 (ADR-004 pendiente): sin implementación en la app por ahora. */
  onUnauthenticated?: UnauthenticatedHandler;
}

/**
 * Provee TanStack Query a la app. El estado remoto vive solo aquí; Zustand (`@/shared/state`)
 * guarda únicamente estado de UI local (FE-01-006).
 */
export function QueryProvider({ children, client, onUnauthenticated }: QueryProviderProps) {
  const [ownClient] = useState(() => client ?? createQueryClient({ onUnauthenticated }));
  return <QueryClientProvider client={client ?? ownClient}>{children}</QueryClientProvider>;
}
