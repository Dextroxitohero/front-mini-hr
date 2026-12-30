import { useRef, useState } from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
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

/** Uso controlado, sin `trigger`: el texto sale de un dato que se descarta al cerrar. */
function Controlled({ onConfirm, withReturnFocus = true }: { onConfirm: () => void | Promise<void>; withReturnFocus?: boolean }) {
  const [item, setItem] = useState<string | null>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button ref={openerRef} onClick={() => setItem('Nómina')}>
        Quitar
      </Button>
      <ConfirmDialog
        open={item !== null}
        onOpenChange={(open) => !open && setItem(null)}
        title={item ? `¿Quitar «${item}»?` : 'Quitar'}
        description={<span>{item ? `Se quitará ${item}.` : 'Nada'}</span>}
        onConfirm={onConfirm}
        returnFocus={withReturnFocus ? () => openerRef.current : undefined}
      />
    </>
  );
}

/** jsdom no anima: simula la animación de salida para que Radix mantenga el diálogo montado al cerrar. */
function simulateExitAnimation() {
  const original = window.getComputedStyle.bind(window);
  jest.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const styles = original(element, pseudo);
    return new Proxy(styles, {
      get: (target, key) => {
        if (key === 'animationName') {
          // Se evalúa en cada lectura: Radix guarda el objeto, que en el navegador está vivo.
          return element.getAttribute('data-state') === 'closed' ? 'exit' : 'enter';
        }
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function' ? (value.bind(target) as unknown) : value;
      },
    });
  });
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

  describe('foco al cerrar', () => {
    it.each(['Cancelar', 'Escape', 'Confirmar'])('con trigger, %s lo devuelve al trigger', async (how) => {
      const { user } = setup(jest.fn());
      const trigger = screen.getByRole('button', { name: 'Eliminar' });

      await user.click(trigger);
      await screen.findByRole('alertdialog');
      if (how === 'Escape') {
        await user.keyboard('{Escape}');
      } else {
        await user.click(screen.getByRole('button', { name: how === 'Cancelar' ? 'Cancelar' : 'Sí, eliminar' }));
      }

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      await waitFor(() => expect(trigger).toHaveFocus());
    });

    it.each(['Cancelar', 'Escape', 'Confirmar'])('controlado, %s lo lleva al destino de returnFocus', async (how) => {
      const { user } = renderWithUser(<Controlled onConfirm={jest.fn()} />);
      const opener = screen.getByRole('button', { name: 'Quitar' });

      await user.click(opener);
      expect(await screen.findByRole('button', { name: 'Cancelar' })).toHaveFocus();
      if (how === 'Escape') {
        await user.keyboard('{Escape}');
      } else {
        await user.click(screen.getByRole('button', { name: how }));
      }

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      await waitFor(() => expect(opener).toHaveFocus());
    });

    it('si la acción falla y el diálogo sigue abierto, el foco no sale de él', async () => {
      const { user } = renderWithUser(<Controlled onConfirm={jest.fn().mockRejectedValue(new Error('falló'))} />);

      await user.click(screen.getByRole('button', { name: 'Quitar' }));
      await user.click(await screen.findByRole('button', { name: 'Confirmar' }));

      expect(await screen.findByRole('button', { name: 'Confirmar' })).toBeEnabled();
      expect(screen.getByRole('alertdialog')).toContainElement(document.activeElement as HTMLElement);
    });

    it('returnFocus es opcional: sin él un diálogo controlado se cierra igual que antes', async () => {
      const { user } = renderWithUser(<Controlled onConfirm={jest.fn()} withReturnFocus={false} />);

      await user.click(screen.getByRole('button', { name: 'Quitar' }));
      await user.click(await screen.findByRole('button', { name: 'Cancelar' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    });
  });

  it('el título y la descripción no cambian durante la animación de cierre', async () => {
    simulateExitAnimation();
    const { user } = renderWithUser(<Controlled onConfirm={jest.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Quitar' }));
    const dialog = await screen.findByRole('alertdialog', { name: '¿Quitar «Nómina»?' });
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(dialog).toHaveAttribute('data-state', 'closed'));
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent('¿Quitar «Nómina»?');
    expect(dialog).toHaveTextContent('Se quitará Nómina.');

    const end = new Event('animationend', { bubbles: true });
    Object.defineProperty(end, 'animationName', { value: 'exit' });
    fireEvent(dialog, end);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });
});
