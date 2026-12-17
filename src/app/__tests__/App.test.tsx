import { screen } from '@testing-library/react';
import { App } from '@/app/App';
import { renderWithUser } from '@/test/render';

describe('App', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('sin sesión lleva a la pantalla de inicio de sesión mock', async () => {
    renderWithUser(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión (mock)' })).toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('tras elegir una identidad navega a su ámbito', async () => {
    const { user } = renderWithUser(<App />);

    await user.click(await screen.findByRole('button', { name: 'Entrar como Empleado' }));

    expect(await screen.findByRole('heading', { name: 'Mi portal' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/me');
  });
});
