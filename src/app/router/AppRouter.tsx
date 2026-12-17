import { BrowserRouter } from 'react-router';
import { AppRoutes } from './AppRoutes';

/**
 * Router declarativo (BrowserRouter + useRoutes). Se eligió sobre createBrowserRouter porque
 * aún no hay loaders/actions y los data routers requieren Request/fetch, que jsdom (Jest) no trae.
 */
export function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
