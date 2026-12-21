import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { createQueryClient, type UnauthenticatedHandler } from '@/shared/api/query';


export interface QueryProviderProps {
  children: ReactNode;
  /**
   * Cliente ya creado (pruebas). Se respeta en cada render y el provider **no** lo limpia al
   * desmontar (pertenece a quien lo creó). Si falta, se crea uno propio por montaje.
   */
  client?: QueryClient;
  /**
   * Punto de extensión 401 (ADR-004 pendiente): sin implementación en la app por ahora. Se lee
   * vía ref, así que cambiar la prop surte efecto sin recrear el cliente.
   */
  onUnauthenticated?: UnauthenticatedHandler;
}

/**
 * Provee TanStack Query. El estado remoto vive solo aquí; Zustand (`@/shared/state`) guarda
 * únicamente estado de UI local (FE-01-006).
 *
 * El cliente propio se crea de forma síncrona en el primer render y vive lo que vive este montaje.
 * Para aislar identidades se monta con `key` (ver `SessionScopedQueryProvider`): al desmontar se
 * cancelan las queries en vuelo y se vacía el caché del cliente anterior.
 */
export function QueryProvider({ children, client, onUnauthenticated }: QueryProviderProps) {
  // Contenedor mutable del handler vigente: el cliente lo consulta al ocurrir un 401, nunca en render.
  const [{ ownClient, handlerRef }] = useState(() => {
    const box: { current: UnauthenticatedHandler | undefined } = { current: onUnauthenticated };
    return {
      handlerRef: box,
      ownClient: client ? undefined : createQueryClient({ onUnauthenticated: (error, source) => box.current?.(error, source) }),
    };
  });
  useEffect(() => {
    handlerRef.current = onUnauthenticated;
  }, [handlerRef, onUnauthenticated]);

  useEffect(() => {
    if (!ownClient) {
      return undefined;
    }
    let active = true;
    return () => {
      active = false;
      // Diferido: en StrictMode (dev) el efecto se desmonta y vuelve a montar al instante; solo se
      // limpia si el provider se desmontó de verdad (p. ej. cambio de identidad).
      setTimeout(() => {
        if (!active) {
          void ownClient.cancelQueries();
          ownClient.clear();
          ownClient.getMutationCache().clear();
        }
      }, 0);
    };
  }, [ownClient]);

  // `ownClient` solo es undefined si se recibió `client` en el primer render.
  return <QueryClientProvider client={(client ?? ownClient)!}>{children}</QueryClientProvider>;
}
