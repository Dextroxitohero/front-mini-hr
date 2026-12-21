import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useSession } from '@/shared/auth';

/**
 * Vacía el caché de TanStack Query cuando cambia la identidad de sesión (usuario, tenant o ámbito),
 * incluido el cierre de sesión. Evita mostrar datos de otra persona o de otro tenant tras cambiar de
 * sesión. Requiere `SessionProvider` y `QueryClientProvider` por encima.
 */
export function SessionQueryCacheGuard() {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const identity = session ? `${session.userId}|${session.tenantId ?? ''}|${session.scope}` : '';
  const previous = useRef(identity);

  useEffect(() => {
    if (previous.current !== identity) {
      previous.current = identity;
      queryClient.clear();
    }
  }, [identity, queryClient]);

  return null;
}
