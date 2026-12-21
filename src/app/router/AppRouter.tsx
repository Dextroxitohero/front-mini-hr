import { BrowserRouter } from 'react-router';
import { AppRoutes } from './AppRoutes';

/**
 * Router declarativo (BrowserRouter + useRoutes). Se eligió sobre createBrowserRouter porque
 * aún no hay loaders/actions y los data routers requieren Request/fetch, que jsdom (Jest) no trae.
 *
 * Este componente se remonta con cada cambio de identidad (cuelga de `SessionScopedQueryProvider`,
 * que usa `key` por identidad): debe seguir siendo un router de URL para conservar ruta y
 * `history.state`. Si se migra a `createBrowserRouter`, crear el router a nivel de módulo (fuera
 * del componente) y aquí solo renderizar `<RouterProvider router={router} />`.
 */
export function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
