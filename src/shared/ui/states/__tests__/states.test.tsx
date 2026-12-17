import { screen } from '@testing-library/react';
import { AccessDeniedState, EmptyState, ErrorState, LoadingState } from '@/shared/ui/states';
import { renderWithUser } from '@/test/render';

describe('LoadingState', () => {
  it('se anuncia como status ocupado con el texto por defecto', () => {
    renderWithUser(<LoadingState />);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status).toHaveTextContent('Cargando…');
  });

  it('acepta un texto personalizado', () => {
    renderWithUser(<LoadingState label="Cargando empleados…" />);

    expect(screen.getByRole('status')).toHaveTextContent('Cargando empleados…');
  });
});

describe('EmptyState', () => {
  it('muestra título, descripción y acción', () => {
    renderWithUser(
      <EmptyState title="Sin empleados" description="Aún no registras empleados." action={<button>Crear</button>} />,
    );

    expect(screen.getByRole('heading', { name: 'Sin empleados' })).toBeInTheDocument();
    expect(screen.getByText('Aún no registras empleados.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear' })).toBeInTheDocument();
  });
});

describe('ErrorState', () => {
  it('se anuncia como alerta y muestra el folio de soporte', () => {
    renderWithUser(<ErrorState requestId="8c1f0f2e-4b7a" />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Algo salió mal');
    expect(alert).toHaveTextContent('Folio de soporte: 8c1f0f2e-4b7a');
  });

  it('llama a onRetry al pulsar Reintentar', async () => {
    const onRetry = jest.fn();
    const { user } = renderWithUser(<ErrorState onRetry={onRetry} />);

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('no muestra botón ni folio si no se proporcionan', () => {
    renderWithUser(<ErrorState />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(/Folio de soporte/)).not.toBeInTheDocument();
  });
});

describe('AccessDeniedState', () => {
  it('muestra el mensaje de acceso restringido como alerta', () => {
    renderWithUser(<AccessDeniedState action={<a href="/">Volver al inicio</a>} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(screen.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/');
  });
});
