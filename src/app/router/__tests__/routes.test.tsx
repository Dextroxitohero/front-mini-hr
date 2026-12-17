import { screen } from '@testing-library/react';
import { AppRoutes } from '@/app/router';
import { MOCK_SESSIONS } from '@/shared/auth';
import { renderInRouter } from '@/test/render';

describe('rutas protegidas', () => {
  it('sin sesión redirige a /login y, tras entrar, vuelve a la ruta pedida', async () => {
    const { location, user } = renderInRouter(<AppRoutes />, { initialPath: '/app?tab=equipo' });

    expect(await screen.findByRole('heading', { name: 'Iniciar sesión (mock)' })).toBeInTheDocument();
    expect(location.current?.pathname).toBe('/login');

    await user.click(screen.getByRole('button', { name: 'Entrar como Admin de tenant' }));

    expect(await screen.findByRole('heading', { name: 'Panel de la empresa' })).toBeInTheDocument();
    expect(location.current?.pathname).toBe('/app');
    expect(location.current?.search).toBe('?tab=equipo');
  });

  it.each([
    ['superadmin', '/admin', 'Panel de plataforma'],
    ['tenantAdmin', '/app', 'Panel de la empresa'],
    ['employee', '/me', 'Mi portal'],
  ] as const)('"/" lleva a %s a %s', async (id, path, heading) => {
    const { location } = renderInRouter(<AppRoutes />, { session: MOCK_SESSIONS[id] });

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(location.current?.pathname).toBe(path);
  });

  it.each([
    ['employee', '/admin'],
    ['employee', '/app'],
    ['tenantAdmin', '/admin'],
    ['superadmin', '/app'],
    ['superadmin', '/me'],
  ] as const)('%s no puede entrar a %s: ve acceso restringido sin redirección', async (id, path) => {
    const { location } = renderInRouter(<AppRoutes />, { initialPath: path, session: MOCK_SESSIONS[id] });

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(location.current?.pathname).toBe(path);
    expect(screen.getByRole('link', { name: 'Ir a mi inicio' })).toBeInTheDocument();
  });

  it('cerrar sesión devuelve a /login', async () => {
    const { location, user } = renderInRouter(<AppRoutes />, {
      initialPath: '/me',
      session: MOCK_SESSIONS.employee,
    });

    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));

    expect(await screen.findByRole('heading', { name: 'Iniciar sesión (mock)' })).toBeInTheDocument();
    expect(location.current?.pathname).toBe('/login');
  });

  it('una ruta desconocida muestra página no encontrada', async () => {
    renderInRouter(<AppRoutes />, { initialPath: '/no-existe' });

    expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeInTheDocument();
  });

  it('ignora un destino externo en el estado de redirección (open redirect)', async () => {
    const { location, user } = renderInRouter(<AppRoutes />, {
      initialPath: '/login',
      initialState: { from: '//evil.example.com' },
    });

    await user.click(await screen.findByRole('button', { name: 'Entrar como Empleado' }));

    expect(await screen.findByRole('heading', { name: 'Mi portal' })).toBeInTheDocument();
    expect(location.current?.pathname).toBe('/me');
  });
});
