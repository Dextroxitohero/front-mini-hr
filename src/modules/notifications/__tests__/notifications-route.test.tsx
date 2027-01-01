import { act, screen, waitFor, within } from '@testing-library/react';
import { provideRbacApi, renderAppRoutes } from '@/app/__tests__/render-app-routes';
import { SessionScopedQueryProvider } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import type { AuthorizationContext } from '@/modules/rbac';
import { createMockError, createMockRbacApi, deriveAuthorizationContext } from '@/modules/rbac/mocks';
import { installSimulatedClock, setupUser } from '@/modules/rbac/__tests__/simulated-clock';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';
import { renderInRouter } from '@/test/render';

installSimulatedClock();

const { tenantAdmin: TENANT_ADMIN, employee: EMPLOYEE, superadmin: SUPERADMIN } = MOCK_SESSIONS;
const READ = 'notifications:read';
const GUARDED = ['/app/notificaciones', '/app/notificaciones/historial', '/app/notificaciones/historial/mock-notification-sent'] as const;
const DENIED = 'No tienes permiso para ver las notificaciones.';

const renderApp = (options: Parameters<typeof renderAppRoutes>[0]) => ({ ...renderAppRoutes(options), user: setupUser() });

const context = (session: Session, permissions: string[]): AuthorizationContext => ({
  ...deriveAuthorizationContext(session),
  permissions,
});

function provideEffective(respond: (session: Session) => Promise<AuthorizationContext>) {
  const effective = jest.fn(respond);
  provideRbacApi((session) => ({ ...createMockRbacApi({ session }), getEffectivePermissions: () => effective(session!) }));
  return effective;
}
const grant = (...permissions: string[]) => provideEffective(async (session) => context(session, permissions));

const menu = () => screen.getByRole('navigation', { name: /^Navegación de/ });
const main = () => within(screen.getByRole('main'));
/** Nada de lo que protege el permiso está en la página; «Mis preferencias» no depende de él. */
function expectClosed(path: string) {
  expect(main().queryByRole('link', { name: 'Historial' })).not.toBeInTheDocument();
  expect(main().queryByText('Estados de un mensaje')).not.toBeInTheDocument();
  expect(main().queryByText('Destinatario')).not.toBeInTheDocument();
  expect(main().queryByRole('group', { name: /^(Filtros|Mensajes)$/ })).not.toBeInTheDocument();
  if (path === GUARDED[0]) {
    expect(main().getByRole('link', { name: 'Mis preferencias' })).toBeInTheDocument();
  }
}

describe('con notifications:read', () => {
  it('del menú al centro, con los estados de un mensaje', async () => {
    grant(READ);
    const { user, location } = renderApp({ initialPath: '/app', session: TENANT_ADMIN });

    await user.click(await within(menu()).findByRole('link', { name: 'Notificaciones' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Notificaciones' })).toBeInTheDocument();
    expect(within(menu()).getByRole('link', { name: 'Notificaciones' })).toHaveAttribute('aria-current', 'page');
    const terms = (await main().findAllByRole('term')).map((term) => term.textContent);
    expect(terms).toEqual(['En cola', 'Enviado', 'Entregado', 'Fallido', 'Fallido · reintentable']);
    expect(location.current?.pathname).toBe(GUARDED[0]);
  });

  it('del centro al historial, y vuelta', async () => {
    grant(READ);
    const { user, location } = renderApp({ initialPath: GUARDED[0], session: TENANT_ADMIN });
    await user.click(await main().findByRole('link', { name: 'Historial' }));
    expect(location.current?.pathname).toBe('/app/notificaciones/historial');
    expect(await main().findByRole('table', { name: 'Historial de mensajes' })).toBeInTheDocument();
    await user.click(main().getByRole('link', { name: 'Volver a notificaciones' }));
    expect(location.current?.pathname).toBe(GUARDED[0]);
  });

  it('del centro a las preferencias', async () => {
    grant(READ);
    const { user, location } = renderApp({ initialPath: GUARDED[0], session: TENANT_ADMIN });
    await within(menu()).findByRole('link', { name: 'Notificaciones' });
    await user.click(main().getByRole('link', { name: 'Mis preferencias' }));
    expect(location.current?.pathname).toBe('/app/notificaciones/preferencias');
    expect(screen.getByRole('heading', { level: 1, name: 'Mis preferencias de notificaciones' })).toBeInTheDocument();
    // Una sola página actual en el menú.
    const current = within(menu()).getAllByRole('link').filter((link) => link.hasAttribute('aria-current'));
    expect(current.map((link) => link.textContent)).toEqual(['Mis preferencias']);
  });
});

describe.each(GUARDED)('%s falla cerrada', (path) => {
  it.each([
    ['sin permisos', []],
    ['solo con notifications:retry', ['notifications:retry']],
  ])('URL directa %s: denegada y sin entrada en el menú', async (_label, permissions) => {
    grant(...permissions);
    const { location } = renderAppRoutes({ initialPath: path, session: TENANT_ADMIN });
    expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    expect(location.current?.pathname).toBe(path);
    expect(within(menu()).queryByRole('link', { name: 'Notificaciones' })).not.toBeInTheDocument();
    expectClosed(path);
  });

  it('con el permiso de otro tenant: denegada', async () => {
    provideEffective(async (session) => ({ ...context(session, [READ]), tenantId: 'mock-other-tenant' }));
    renderAppRoutes({ initialPath: path, session: TENANT_ADMIN });
    expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    expectClosed(path);
  });

  it('permisos pendientes: carga', async () => {
    provideEffective(() => new Promise(() => undefined));
    renderAppRoutes({ initialPath: path, session: TENANT_ADMIN });
    expect(await screen.findByText('Cargando permisos…')).toBeInTheDocument();
    expectClosed(path);
  });

  it('error: aviso con folio; «Reintentar» abre la página y lleva el foco al título', async () => {
    const effective = grant(READ);
    effective.mockRejectedValueOnce(createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-500' }));
    const { user } = renderApp({ initialPath: path, session: TENANT_ADMIN });
    expect(await screen.findByRole('alert')).toHaveTextContent('req-500');
    expectClosed(path);

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await main().findByText(/^(Estados de un mensaje|Estado)$/, { selector: 'h2, label, dt' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('401: avisa de que la sesión no es válida', async () => {
    const message = 'Tu sesión no es válida. Inicia sesión de nuevo.';
    provideEffective(() => Promise.reject(createMockError({ status: 401, code: 'UNAUTHENTICATED', message })));
    renderAppRoutes({ initialPath: path, session: TENANT_ADMIN });
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expectClosed(path);
  });

  it('sin sesión lleva a /login', async () => {
    const { location } = renderAppRoutes({ initialPath: path });
    await waitFor(() => expect(location.current?.pathname).toBe('/login'));
  });

  it('al cambiar de identidad no conserva el acceso de la anterior', async () => {
    const other: Session = { ...TENANT_ADMIN, userId: 'mock-tenant-admin-2', tenantId: 'mock-other-tenant' };
    let signIn!: (session: Session) => void;
    function Controls() {
      signIn = useSession().signIn;
      return null;
    }
    provideEffective(async (session) => context(session, session.userId === other.userId ? [] : [READ]));
    renderInRouter(
      <SessionScopedQueryProvider>
        <Controls />
        <AppRoutes />
      </SessionScopedQueryProvider>,
      { initialPath: path, session: TENANT_ADMIN },
    );
    expect(await within(menu()).findByRole('link', { name: 'Notificaciones' })).toBeInTheDocument();

    act(() => signIn(other));
    expect(within(menu()).queryByRole('link', { name: 'Notificaciones' })).not.toBeInTheDocument();
    expectClosed(path);
    expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    expect(within(menu()).queryByRole('link', { name: 'Notificaciones' })).not.toBeInTheDocument();
  });
});

describe('«Mis preferencias» solo requiere sesión', () => {
  it.each([
    ['tenant', '/app', '/app/notificaciones/preferencias', TENANT_ADMIN],
    ['self', '/me', '/me/notificaciones', EMPLOYEE],
  ] as const)('%s: en el menú y accesible sin ningún permiso', async (_scope, home, path, session) => {
    grant();
    const { user, location } = renderApp({ initialPath: home, session });
    await user.click(within(await screen.findByRole('navigation')).getByRole('link', { name: 'Mis preferencias' }));
    expect(location.current?.pathname).toBe(path);
    expect(screen.getByRole('heading', { level: 1, name: 'Mis preferencias de notificaciones' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('también si los permisos fallan', async () => {
    provideEffective(() => Promise.reject(createMockError({ status: 500, code: 'INTERNAL_ERROR' })));
    renderAppRoutes({ initialPath: '/app/notificaciones/preferencias', session: TENANT_ADMIN });
    expect(await screen.findByRole('heading', { level: 1, name: 'Mis preferencias de notificaciones' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

it('plataforma no tiene ruta de notificaciones', async () => {
  renderAppRoutes({ initialPath: '/admin/notificaciones', session: SUPERADMIN });
  expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeInTheDocument();
});
