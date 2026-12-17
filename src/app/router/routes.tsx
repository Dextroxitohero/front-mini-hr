import type { RouteObject } from 'react-router';
import { HomeRedirect } from './pages/HomeRedirect';
import { MockLoginPage } from './pages/MockLoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { RequireAccess } from './RequireAccess';

/**
 * Árbol de rutas. Públicas: /login. Protegidas por ámbito:
 * - /admin/* → plataforma (SuperAdmin)
 * - /app/*   → tenant (Admin de tenant)
 * - /me/*    → autoservicio del empleado
 * Los módulos de dominio (P1+) agregan sus rutas como hijas de cada ámbito.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <HomeRedirect /> },
  { path: '/login', element: <MockLoginPage /> },
  {
    path: '/admin',
    element: (
      <RequireAccess scopes={['platform']} anyRole={['superadmin']}>
        <PlaceholderPage title="Panel de plataforma" />
      </RequireAccess>
    ),
  },
  {
    path: '/app',
    element: (
      <RequireAccess scopes={['tenant']} anyRole={['tenant_admin']}>
        <PlaceholderPage title="Panel de la empresa" />
      </RequireAccess>
    ),
  },
  {
    path: '/me',
    element: (
      <RequireAccess scopes={['self']} anyRole={['employee']}>
        <PlaceholderPage title="Mi portal" />
      </RequireAccess>
    ),
  },
  { path: '*', element: <NotFoundPage /> },
];
