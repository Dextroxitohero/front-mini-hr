import userEvent from '@testing-library/user-event';

/**
 * Reloj simulado en cada test del archivo. Solo avanza cuando la prueba espera, así que el límite de 1 s de `findBy` y `waitFor` no
 * depende de lo cargado que esté el equipo.
 */
export function installSimulatedClock() {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick'] });
  });
  afterEach(() => {
    jest.useRealTimers();
  });
}

/** `user-event` con ese reloj. `nextTick` deja terminar las promesas pendientes (p. ej. la respuesta del mock) antes de seguir. */
export const setupUser = () =>
  userEvent.setup({
    advanceTimers: async (ms) => {
      jest.advanceTimersByTime(ms);
      await new Promise<void>((resolve) => process.nextTick(resolve));
    },
  });
