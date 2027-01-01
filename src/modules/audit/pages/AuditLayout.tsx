import { Outlet } from 'react-router';
import { AuditApiProvider } from '../context/AuditApiProvider';

/** Ruta contenedora del módulo: sus páginas comparten el adaptador de datos. */
export function AuditLayout() {
  return (
    <AuditApiProvider>
      <Outlet />
    </AuditApiProvider>
  );
}
