import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { installSimulatedClock, settle, setupUser } from '../simulated-clock';

const isSimulated = () => Object.prototype.hasOwnProperty.call(setTimeout, 'clock');
const FINISHED = /el test ya terminó/;

/** Muestra «listo» solo si React ejecuta sus efectos: con un `act` abierto de otro test se queda en «cargando». */
function Probe() {
  const text = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    text.current!.textContent = 'listo';
  }, []);
  return <p ref={text}>cargando</p>;
}

/**
 * Un timeout visto desde el test siguiente: Jest da por acabado el test, pero su función sigue. Aquí se consigue sin esperar 5 s, al no
 * esperar a `work`.
 */
function abandon(work: () => Promise<unknown>) {
  const state: { outcome: 'en curso' | 'completado' | 'detenido'; error?: unknown } = { outcome: 'en curso' };
  void work().then(
    () => (state.outcome = 'completado'),
    (error: unknown) => Object.assign(state, { outcome: 'detenido', error }),
  );
  return state;
}

describe('un test que agota su tiempo no arrastra al siguiente', () => {
  installSimulatedClock();

  // No es un `jest.fn()`: Jest borra sus llamadas entre un test y otro.
  const resumed: string[] = [];
  const neverTrue = () => {
    throw new Error('sigue esperando');
  };

  describe.each<[string, () => Promise<unknown>, 'completado' | 'detenido', RegExp | undefined]>([
    ['un `settle`', () => settle(() => undefined, 20), 'detenido', FINISHED],
    ['un `settle` más largo que la limpieza', () => settle(() => setInterval(() => undefined, 100), 5000), 'detenido', FINISHED],
    ['varios `settle` seguidos', async () => {
      await settle(() => undefined, 20).catch(() => undefined);
      await settle(() => undefined, 20);
    }, 'detenido', FINISHED],
    ['un `act` que espera al reloj', () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 500))), 'completado', undefined],
    ['un `waitFor`', () => waitFor(neverTrue), 'detenido', /sigue esperando/],
    ['un `waitFor` más largo que la limpieza', () => waitFor(neverTrue, { timeout: 60_000 }), 'detenido', /fake timers to real timers/],
  ])('%s', (_label, work, outcome, error) => {
    let abandoned: ReturnType<typeof abandon> | undefined;

    it('queda a medias', () => {
      render(<Probe />);
      abandoned = abandon(work);
      expect(abandoned.outcome).toBe('en curso');
    });

    it('el siguiente encuentra el entorno limpio', async () => {
      expect(abandoned?.outcome).toBe(outcome);
      if (error) {
        expect((abandoned?.error as Error).message).toMatch(error);
      }
      render(<Probe />);
      expect(screen.getByText('listo')).toBeInTheDocument();
      await settle(() => undefined, 5);
      expect(screen.getAllByText('listo')).toHaveLength(1);
    });
  });

  describe('lo que el test parado tenía por delante', () => {
    let user: ReturnType<typeof setupUser> | undefined;

    it('queda a medias', () => {
      user = setupUser();
      abandon(async () => {
        await settle(() => undefined, 20);
        resumed.push('después de settle');
      });
    });

    it('no se ejecuta durante el siguiente, ni su `user-event` mueve el reloj de este', async () => {
      expect(resumed).toEqual([]);
      render(<button type="button">Guardar</button>);
      const before = Date.now();
      await expect(user!.click(screen.getByRole('button', { name: 'Guardar' }))).rejects.toThrow(FINISHED);
      expect(Date.now()).toBe(before);
      await setupUser().click(screen.getByRole('button', { name: 'Guardar' }));
    });
  });
});

describe('uso normal', () => {
  const NOW = new Date('2026-03-01T12:00:00Z');

  describe('con el reloj instalado', () => {
    installSimulatedClock({ now: NOW });

    it('empieza en `now` y `settle` ejecuta la acción y avanza lo pedido', async () => {
      expect(isSimulated()).toBe(true);
      expect(Date.now()).toBe(NOW.getTime());
      const action = jest.fn();
      await settle(action, 250);
      expect(action).toHaveBeenCalledTimes(1);
      expect(Date.now()).toBe(NOW.getTime() + 250);
    });

    it('`settle` propaga el error de su acción', async () => {
      const failure = new Error('falla la acción');
      await expect(
        settle(() => {
          throw failure;
        }),
      ).rejects.toBe(failure);
    });

    it('cada test empieza con su propio reloj', () => {
      expect(Date.now()).toBe(NOW.getTime());
    });
  });

  it('al terminar se recupera el reloj real', async () => {
    expect(isSimulated()).toBe(false);
    const action = jest.fn();
    await expect(settle(action)).rejects.toThrow(FINISHED);
    expect(action).not.toHaveBeenCalled();
  });
});
