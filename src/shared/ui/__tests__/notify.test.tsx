import { act, render, screen } from '@testing-library/react';
import { Toaster, notify } from '@/shared/ui/toast';

describe('notify + Toaster', () => {
  afterEach(() => {
    act(() => notify.dismiss());
  });

  it('muestra un toast de éxito con su descripción', async () => {
    render(<Toaster />);

    act(() => {
      notify.success('Empleado guardado', 'Los cambios ya están disponibles.');
    });

    expect(await screen.findByText('Empleado guardado')).toBeInTheDocument();
    expect(screen.getByText('Los cambios ya están disponibles.')).toBeInTheDocument();
  });

  it('un toast de error incluye el folio de soporte', async () => {
    render(<Toaster />);

    act(() => {
      notify.error('No se pudo guardar', { description: 'Intenta de nuevo.', requestId: 'req-9' });
    });

    expect(await screen.findByText('No se pudo guardar')).toBeInTheDocument();
    expect(screen.getByText('Intenta de nuevo. · Folio de soporte: req-9')).toBeInTheDocument();
  });
});
