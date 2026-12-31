import { Outlet } from 'react-router';
import { NotificationsApiProvider } from '../context/NotificationsApiProvider';

/** Ruta contenedora del módulo: sus páginas comparten el adaptador de datos. */
export function NotificationsLayout() {
  return (
    <NotificationsApiProvider>
      <Outlet />
    </NotificationsApiProvider>
  );
}
