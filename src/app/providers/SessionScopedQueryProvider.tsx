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
 *
 * Todo lo que cuelga de `AppProviders` (en `App.tsx`: `AppRouter` y el `Toaster`) está dentro de este
 * subárbol y se **remonta** con cada cambio de identidad. Funciona porque el router es de URL
 * (`BrowserRouter`): la ruta y `history.state` (p. ej. `from` del login) viven en `window.history`
 * y sobreviven al remontaje. Por eso el router debe seguir siendo de URL; un `MemoryRouter` perdería
 * la ruta, y si se migra a un data router (`createBrowserRouter`) hay que crearlo a nivel de módulo,
 * no dentro de este árbol. Los toasts de `sonner` viven en su store global y sobreviven igualmente.
 */
export function SessionScopedQueryProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  return <QueryProvider key={sessionIdentityKey(session)}>{children}</QueryProvider>;
}
