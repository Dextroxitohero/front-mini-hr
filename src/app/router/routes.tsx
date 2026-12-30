import type { RouteObject } from 'react-router';
import { EmployeeLayout, PlatformLayout, TenantLayout } from '@/app/layouts';
import { HomeRedirect } from './pages/HomeRedirect';
import { MockLoginPage } from './pages/MockLoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { RequireAccess } from './RequireAccess';
import { RolesAuditRoute, RolesRoute } from '@/modules/rbac';

/**
 * Árbol de rutas. Públicas: /login. Protegidas por ámbito, cada una con su layout:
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
        <PlatformLayout />
      </RequireAccess>
    ),
    children: [
      { index: true, element: <PlaceholderPage title="Panel de plataforma" /> },
      { path: 'tenants', element: <PlaceholderPage title="Tenants" /> },
      { path: 'roles', element: <RolesRoute /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/app',
    element: (
      <RequireAccess scopes={['tenant']} anyRole={['tenant_admin']}>
        <TenantLayout />
      </RequireAccess>
    ),
    children: [
      { index: true, element: <PlaceholderPage title="Panel de la empresa" /> },
      { path: 'empleados', element: <PlaceholderPage title="Empleados" /> },
      { path: 'roles', element: <RolesRoute /> },
      { path: 'roles/auditoria', element: <RolesAuditRoute /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/me',
    element: (
      <RequireAccess scopes={['self']} anyRole={['employee']}>
        <EmployeeLayout />
      </RequireAccess>
    ),
    children: [
      { index: true, element: <PlaceholderPage title="Mi portal" /> },
      { path: 'perfil', element: <PlaceholderPage title="Mi perfil" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  { path: '*', element: <NotFoundPage standalone /> },
];
