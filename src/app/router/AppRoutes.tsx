import { useRoutes } from 'react-router';
import { routes } from './routes';

/** Renderiza el árbol de rutas; el router (Browser/Memory) lo provee quien lo monta. */
export function AppRoutes() {
  return useRoutes(routes);
}
