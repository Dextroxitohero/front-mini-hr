import type { ReactNode } from 'react';
import { useSession } from '@/shared/auth';
import { QueryProvider } from './QueryProvider';
import { sessionIdentityKey } from './session-identity';

/**
 * Un `QueryClient` por identidad (usuario + tenant + ámbito). Al cambiar la identidad, el subárbol se
 * remonta con `key` en el **mismo render** en que cambia la sesión: ningún hijo llega a renderizar la
 * nueva identidad con datos de la anterior, los `useQuery` montados se re-suscriben al cliente nuevo y
 * vuelven a pedir, y las queries en vuelo del cliente anterior se cancelan. Coste asumido: el estado
 * local de React bajo este provider se reinicia al cambiar de identidad (la URL se conserva).
 */
export function SessionScopedQueryProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  return <QueryProvider key={sessionIdentityKey(session)}>{children}</QueryProvider>;
}
