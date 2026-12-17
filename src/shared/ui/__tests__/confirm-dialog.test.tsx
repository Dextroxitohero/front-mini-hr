import { screen, waitFor } from '@testing-library/react';
import { Button } from '@/shared/ui/components/button';
import { ConfirmDialog } from '@/shared/ui/confirm';
import { renderWithUser } from '@/test/render';

function setup(onConfirm: () => void | Promise<void>) {
  return renderWithUser(
    <ConfirmDialog
      trigger={<Button>Eliminar</Button>}
      title="¿Eliminar registro?"
      description="Esta acción no se puede deshacer."
      confirmLabel="Sí, eliminar"
      destructive
      onConfirm={onConfirm}
    />,
  );
}

describe('ConfirmDialog', () => {
  it('se abre como alertdialog accesible con título y descripción', async () => {
    const { user } = setup(jest.fn());

    await user.click(screen.getByRole('button', { name: 'Eliminar' }));

    const dialog = await screen.findByRole('alertdialog', { name: '¿Eliminar registro?' });
    expect(dialog).toHaveAccessibleDescription('Esta acción no se puede deshacer.');
  });

  it('cancelar cierra sin ejecutar la acción', async () => {
    const onConfirm = jest.fn();
    const { user } = setup(onConfirm);

    await user.click(screen.getByRole('button', { name: 'Eliminar' }));
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('espera la acción asíncrona: deshabilita botones y cierra al terminar', async () => {
    let resolve!: () => void;
    const onConfirm = jest.fn(() => new Promise<void>((r) => (resolve = r)));
    const { user } = setup(onConfirm);

    await user.click(screen.getByRole('button', { name: 'Eliminar' }));
    await user.click(await screen.findByRole('button', { name: 'Sí, eliminar' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Procesando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();

    resolve();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('si la acción falla, el diálogo sigue abierto y se puede reintentar', async () => {
    const onConfirm = jest.fn().mockRejectedValueOnce(new Error('falló')).mockResolvedValueOnce(undefined);
    const { user } = setup(onConfirm);

    await user.click(screen.getByRole('button', { name: 'Eliminar' }));
    await user.click(await screen.findByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByRole('button', { name: 'Sí, eliminar' })).toBeEnabled();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });
});
