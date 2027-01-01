import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let installed = false;

/**
 * Reloj simulado en cada test del archivo. Solo avanza cuando la prueba espera: el límite de 1 s de `findBy` y `waitFor` no depende de
 * lo cargado que esté el equipo, y las esperas entre consultas no gastan tiempo real.
 */
export function installSimulatedClock({ now }: { now?: Date } = {}) {
  beforeEach(() => {
    // `Intl` real: las pruebas sustituyen la zona horaria del navegador en su prototipo.
    jest.useFakeTimers({ now, doNotFake: ['nextTick', 'queueMicrotask', 'Intl' as 'nextTick'] });
    installed = true;
  });
  afterEach(() => {
    installed = false;
    jest.useRealTimers();
  });
}

/**
 * `user-event` con ese reloj, si está instalado. `nextTick` deja terminar las promesas pendientes (p. ej. la respuesta del mock) antes de
 * seguir.
 */
export const setupUser = () =>
  installed
    ? userEvent.setup({
        advanceTimers: async (ms) => {
          jest.advanceTimersByTime(ms);
          await new Promise<void>((resolve) => process.nextTick(resolve));
        },
      })
    : userEvent.setup();

/** Ejecuta `action` y deja que TanStack Query avise a React, que con este reloj no ocurre hasta que avanza. */
export const settle = (action: () => unknown, ms = 0) =>
  act(async () => {
    action();
    await jest.advanceTimersByTimeAsync(ms);
  });
