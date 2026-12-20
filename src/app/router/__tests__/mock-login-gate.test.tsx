import { screen } from '@testing-library/react';
import { AppRoutes } from '@/app/router';
import { MOCK_SESSIONS } from '@/shared/auth';
import type { PublicConfig } from '@/shared/config';
import * as runtime from '@/shared/config/runtime';
import { testPublicConfig } from '@/test/config-runtime.mock';
import { renderInRouter } from '@/test/render';

const MOCK_BUTTON = /entrar como/i;

function setAppEnv(appEnv: PublicConfig['appEnv']) {
  jest.spyOn(runtime, 'getPublicConfig').mockReturnValue({ ...testPublicConfig, appEnv });
}

/** Módulo real sustituido en src/test/setup.ts; se muta para simular un build de production. */
const availability = jest.requireMock<{ AVAILABLE_MOCK_SESSIONS: typeof MOCK_SESSIONS | null }>(
  '@/shared/auth/mock-availability',
);

describe('bloqueo del login mock', () => {
  describe('con appEnv production (caso negativo de seguridad)', () => {
    beforeEach(() => setAppEnv('production'));

    it('/login no ofrece ningún botón "Entrar como…"', async () => {
      const { location } = renderInRouter(<AppRoutes />, { initialPath: '/login' });

      expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
      expect(screen.getByText('El inicio de sesión todavía no está disponible.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: MOCK_BUTTON })).not.toBeInTheDocument();
      expect(screen.queryAllByRole('button')).toHaveLength(0);
      expect(screen.queryByText(/\(mock\)/)).not.toBeInTheDocument();
      expect(location.current?.pathname).toBe('/login');
    });

    it.each(['/app', '/admin', '/me'])(
      'una ruta protegida (%s) sin sesión acaba en /login sin forma de crear sesión mock',
      async (path) => {
        const { location } = renderInRouter(<AppRoutes />, { initialPath: path });

        expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
        expect(location.current?.pathname).toBe('/login');
        expect(screen.queryByRole('button', { name: MOCK_BUTTON })).not.toBeInTheDocument();
      },
    );
  });

  describe('con un build de production (sin sesiones mock en el bundle)', () => {
    let original: typeof MOCK_SESSIONS | null;

    beforeEach(() => {
      original = availability.AVAILABLE_MOCK_SESSIONS;
      availability.AVAILABLE_MOCK_SESSIONS = null;
    });

    afterEach(() => {
      availability.AVAILABLE_MOCK_SESSIONS = original;
    });

    it('/login no ofrece botones aunque appEnv no sea production', async () => {
      setAppEnv('development');
      renderInRouter(<AppRoutes />, { initialPath: '/login' });

      expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: MOCK_BUTTON })).not.toBeInTheDocument();
    });
  });

  describe.each(['development', 'staging'] as const)('con appEnv %s (control)', (appEnv) => {
    beforeEach(() => setAppEnv(appEnv));

    it('/login ofrece las tres identidades y entrar crea la sesión', async () => {
      const { location, user } = renderInRouter(<AppRoutes />, { initialPath: '/login' });

      expect(await screen.findByRole('heading', { name: 'Iniciar sesión (mock)' })).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: MOCK_BUTTON })).toHaveLength(3);

      await user.click(screen.getByRole('button', { name: 'Entrar como SuperAdmin' }));

      expect(await screen.findByRole('heading', { name: 'Panel de plataforma' })).toBeInTheDocument();
      expect(location.current?.pathname).toBe('/admin');
    });
  });
});
