import type { RouteObject } from 'react-router';
import { EmployeeLayout, PlatformLayout, TenantLayout } from '@/app/layouts';
import { HomeRedirect } from './pages/HomeRedirect';
import { MockLoginPage } from './pages/MockLoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { ProtectedArea } from './ProtectedArea';
import {
  NotificationMessagePage,
  NotificationPreferencesPage,
  NotificationsHistoryPage,
  NotificationsLayout,
  NotificationsPage,
} from '@/modules/notifications';
import { RolesAuditPage, RolesPage } from '@/modules/rbac';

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
      <ProtectedArea scopes={['platform']} anyRole={['superadmin']}>
        <PlatformLayout />
      </ProtectedArea>
    ),
    children: [
      { index: true, element: <PlaceholderPage title="Panel de plataforma" /> },
      { path: 'tenants', element: <PlaceholderPage title="Tenants" /> },
      { path: 'roles', element: <RolesPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/app',
    element: (
      <ProtectedArea scopes={['tenant']} anyRole={['tenant_admin']}>
        <TenantLayout />
      </ProtectedArea>
    ),
    children: [
      { index: true, element: <PlaceholderPage title="Panel de la empresa" /> },
      { path: 'empleados', element: <PlaceholderPage title="Empleados" /> },
      { path: 'roles', element: <RolesPage /> },
      { path: 'roles/auditoria', element: <RolesAuditPage /> },
      {
        path: 'notificaciones',
        element: <NotificationsLayout />,
        children: [
          { index: true, element: <NotificationsPage /> },
          { path: 'historial', element: <NotificationsHistoryPage /> },
          { path: 'historial/:messageId', element: <NotificationMessagePage /> },
          { path: 'preferencias', element: <NotificationPreferencesPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/me',
    element: (
      <ProtectedArea scopes={['self']} anyRole={['employee']}>
        <EmployeeLayout />
      </ProtectedArea>
    ),
    children: [
      { index: true, element: <PlaceholderPage title="Mi portal" /> },
      { path: 'perfil', element: <PlaceholderPage title="Mi perfil" /> },
      {
        path: 'notificaciones',
        element: <NotificationsLayout />,
        children: [{ index: true, element: <NotificationPreferencesPage /> }],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  { path: '*', element: <NotFoundPage standalone /> },
];
