import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createQueryClient, type UnauthenticatedHandler } from '@/shared/api/query';

export interface QueryProviderProps {
  children: ReactNode;
  /**
   * Cliente ya creado (pruebas). Se respeta en cada render y el provider **no** lo limpia al
   * desmontar (pertenece a quien lo creó). Si falta, se usa uno propio: se crea en el primer render
   * en que haga falta (también si la prop pasa de definida a `undefined`), uno por montaje, y se
   * cancela y vacía cuando el provider se desmonta de verdad.
   */
  client?: QueryClient;
  /**
   * Punto de extensión 401 (ADR-004 pendiente): sin implementación en la app por ahora. Se lee
   * vía ref, así que cambiar la prop surte efecto sin recrear el cliente.
   */
  onUnauthenticated?: UnauthenticatedHandler;
}

type HandlerBox = { current: UnauthenticatedHandler | undefined };

function createOwnClient(handlerBox: HandlerBox): QueryClient {
  return createQueryClient({ onUnauthenticated: (error, source) => handlerBox.current?.(error, source) });
}

/** Cancela lo que esté en vuelo y vacía queries y mutaciones de un cliente que ya no está montado. */
function disposeClient(client: QueryClient): void {
  void client.cancelQueries();
  client.clear();
  client.getMutationCache().clear();
}

/**
 * Provee TanStack Query. El estado remoto vive solo aquí; Zustand (`@/shared/state`) guarda
 * únicamente estado de UI local (FE-01-006).
 *
 * El cliente propio se crea de forma síncrona en render y vive lo que vive este montaje.
 * Para aislar identidades se monta con `key` (ver `SessionScopedQueryProvider`): al desmontar se
 * cancelan las queries en vuelo y se vacía el caché del cliente anterior.
 */
export function QueryProvider({ children, client, onUnauthenticated }: QueryProviderProps) {
  // Contenedor mutable del handler vigente: el cliente lo consulta al ocurrir un 401, nunca en render.
  // `makeClient` crea clientes que consultan ese contenedor.
  const [{ handlerRef, makeClient }] = useState(() => {
    const box: HandlerBox = { current: onUnauthenticated };
    return { handlerRef: box, makeClient: () => createOwnClient(box) };
  });
  useEffect(() => {
    handlerRef.current = onUnauthenticated;
  }, [handlerRef, onUnauthenticated]);

  const [storedOwnClient, setOwnClient] = useState<QueryClient | undefined>(() =>
    client ? undefined : makeClient(),
  );
  const adoptOwnClient = () => {
    // La prop `client` pasó de definida a `undefined`: se crea el cliente propio en este mismo render
    // (patrón "ajustar estado en render"; React repite el render con el estado ya guardado).
    const created = makeClient();
    setOwnClient(created);
    return created;
  };
  const activeClient = client ?? storedOwnClient ?? adoptOwnClient();

  // Cliente propio actualmente montado. Es un ref (compartido entre ejecuciones del efecto) para que
  // el desmontaje simulado de StrictMode, que vuelve a montar el efecto al instante, no limpie el
  // cliente vivo: el timeout solo limpia si nadie lo ha vuelto a marcar como montado.
  const mountedClientRef = useRef<QueryClient | undefined>(undefined);
  useEffect(() => {
    if (!storedOwnClient) {
      return undefined;
    }
    mountedClientRef.current = storedOwnClient;
    return () => {
      mountedClientRef.current = undefined;
      setTimeout(() => {
        if (mountedClientRef.current !== storedOwnClient) {
          disposeClient(storedOwnClient);
        }
      }, 0);
    };
  }, [storedOwnClient]);

  return <QueryClientProvider client={activeClient}>{children}</QueryClientProvider>;
}
