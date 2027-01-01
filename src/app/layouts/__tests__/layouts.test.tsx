import { act, screen, waitFor, within } from '@testing-library/react';
import { renderAppRoutes } from '@/app/__tests__/render-app-routes';
import { MOCK_SESSIONS } from '@/shared/auth';
import { initialUiState, useUiStore } from '@/shared/state';

beforeEach(() => {
  localStorage.clear();
  useUiStore.setState(initialUiState);
});

describe('layouts por ámbito', () => {
  it.each([
    ['superadmin', '/admin', 'Plataforma', ['Inicio', 'Tenants', 'Roles', 'Auditoría']],
    ['tenantAdmin', '/app', 'Empresa', ['Inicio', 'Empleados', 'Roles', 'Auditoría', 'Notificaciones', 'Mis preferencias']],
    ['employee', '/me', 'Mi portal', ['Inicio', 'Mi perfil', 'Mis preferencias']],
  ] as const)('%s ve el layout "%s" con sus landmarks y navegación', async (id, path, area, links) => {
    renderAppRoutes({ initialPath: path, session: MOCK_SESSIONS[id] });

    expect(await screen.findByRole('banner')).toHaveTextContent(`Mini HR · ${area}`);
    expect(screen.getAllByRole('main')).toHaveLength(1);

    const nav = screen.getByRole('navigation', { name: `Navegación de ${area}` });
    // Las entradas con permiso aparecen al confirmarse los permisos efectivos.
    await waitFor(() => expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(links));
    expect(within(nav).getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('session-name')).toHaveTextContent(MOCK_SESSIONS[id].displayName);
  });
});

describe('AppShell accesible', () => {
  it('el primer elemento enfocable es "Saltar al contenido" y apunta al <main>', async () => {
    const { user } = renderAppRoutes({ initialPath: '/app', session: MOCK_SESSIONS.tenantAdmin });
    await screen.findByRole('banner');

    await user.tab();

    const skip = screen.getByRole('link', { name: 'Saltar al contenido' });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute('href', `#${screen.getByRole('main').id}`);
  });

  it('al navegar marca el enlace activo y mueve el foco al contenido', async () => {
    const { user, location } = renderAppRoutes({
      initialPath: '/app',
      session: MOCK_SESSIONS.tenantAdmin,
    });
    const nav = await screen.findByRole('navigation', { name: 'Navegación de Empresa' });

    await user.click(within(nav).getByRole('link', { name: 'Empleados' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Empleados' })).toBeInTheDocument();
    expect(location.current?.pathname).toBe('/app/empleados');
    expect(within(nav).getByRole('link', { name: 'Empleados' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('el menú móvil se abre como diálogo, se cierra con Escape y refleja aria-expanded', async () => {
    const { user } = renderAppRoutes({ initialPath: '/me', session: MOCK_SESSIONS.employee });
    const trigger = await screen.findByRole('button', { name: 'Abrir menú' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: 'Menú' });
    expect(within(dialog).getByRole('navigation', { name: 'Navegación de Mi portal' })).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useUiStore.getState().sidebarOpen).toBe(false);
  });

  it('navegar desde el menú móvil lo cierra', async () => {
    const { user, location } = renderAppRoutes({ initialPath: '/me', session: MOCK_SESSIONS.employee });
    await user.click(await screen.findByRole('button', { name: 'Abrir menú' }));
    const dialog = await screen.findByRole('dialog', { name: 'Menú' });

    await user.click(within(dialog).getByRole('link', { name: 'Mi perfil' }));

    expect(location.current?.pathname).toBe('/me/perfil');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('el botón de tema alterna claro → oscuro → sistema', async () => {
    act(() => useUiStore.getState().setThemePreference('light'));
    const { user } = renderAppRoutes({ initialPath: '/me', session: MOCK_SESSIONS.employee });

    await user.click(await screen.findByRole('button', { name: /^Tema claro/ }));
    expect(useUiStore.getState().themePreference).toBe('dark');

    await user.click(screen.getByRole('button', { name: /^Tema oscuro/ }));
    expect(useUiStore.getState().themePreference).toBe('system');
  });

  it('cerrar sesión desde la cabecera vuelve a /login', async () => {
    const { user, location } = renderAppRoutes({ initialPath: '/admin', session: MOCK_SESSIONS.superadmin });

    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));

    expect(await screen.findByRole('heading', { name: 'Iniciar sesión (mock)' })).toBeInTheDocument();
    expect(location.current?.pathname).toBe('/login');
  });

  it('una subruta desconocida muestra "no encontrada" dentro del layout', async () => {
    renderAppRoutes({ initialPath: '/app/no-existe', session: MOCK_SESSIONS.tenantAdmin });

    expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });
});
