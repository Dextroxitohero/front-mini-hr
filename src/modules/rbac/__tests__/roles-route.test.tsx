import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { AppRoutes } from '@/app/router';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { createFetchMock, mockJsonResponse } from '@/shared/api/testing';
import { MOCK_SESSIONS, SessionProvider, type Session } from '@/shared/auth';
import { renderInRouter } from '@/test/render';
import { RbacApiProvider, RolesPage, useRbacApi } from '..';
import { deriveAuthorizationContext } from '../mocks';

function renderRoute(path: string, session: Session = MOCK_SESSIONS.tenantAdmin) {
  const queryClient = createTestQueryClient();
  return renderInRouter(
    <QueryClientProvider client={queryClient}>
      <AppRoutes />
    </QueryClientProvider>,
    { initialPath: path, session },
  );
}

describe('ruta protegida de roles', () => {
  it('Admin de tenant entra a /app/roles desde el menú y ve los roles (mock por defecto)', async () => {
    const { user, location } = renderRoute('/app');
    const nav = await screen.findByRole('navigation', { name: 'Navegación de Empresa' });

    await user.click(within(nav).getByRole('link', { name: 'Roles' }));

    expect(location.current?.pathname).toBe('/app/roles');
    expect(await screen.findByRole('heading', { level: 1, name: 'Roles' })).toBeInTheDocument();
    expect(await screen.findByRole('table', {}, { timeout: 3000 })).toHaveTextContent('Administrador');
  });

  it('SuperAdmin entra a /admin/roles y ve roles de plataforma', async () => {
    renderRoute('/admin/roles', MOCK_SESSIONS.superadmin);

    expect(await screen.findByRole('table', {}, { timeout: 3000 })).toHaveTextContent('SuperAdmin');
  });

  it.each([
    ['employee', '/app/roles'],
    ['tenantAdmin', '/admin/roles'],
    ['superadmin', '/app/roles'],
  ] as const)('%s no puede entrar a %s', async (id, path) => {
    renderRoute(path, MOCK_SESSIONS[id]);

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('RbacApiProvider', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("con source='real' usa el cliente REST del Gateway (§11)", async () => {
    const { fetch, calls } = createFetchMock(
      mockJsonResponse(deriveAuthorizationContext(MOCK_SESSIONS.employee)),
    );
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch;

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <SessionProvider initialSession={MOCK_SESSIONS.employee}>
          <RbacApiProvider source="real">
            <RolesPage />
          </RbacApiProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(calls[0]!.url).toBe('http://localhost:3000/api/v1/permissions/effective');
  });

  it('useRbacApi fuera del provider falla con un mensaje claro', () => {
    function Orphan() {
      useRbacApi();
      return null;
    }
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Orphan />)).toThrow('useRbacApi debe usarse dentro de <RbacApiProvider>.');
  });
});
