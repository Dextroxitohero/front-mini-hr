import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/** El reloj de un test. Cada test tiene el suyo, para distinguir al que agotó su tiempo y sigue ejecutándose del que corre ahora. */
interface Clock {
  /** Esperas de `settle` sin terminar: cada una mantiene abierto un `act`. */
  settling: Set<Promise<unknown>>;
}

/** Límite de `findBy` y `waitFor`. */
const ASYNC_UTIL_TIMEOUT = 1000;

let current: Clock | undefined;

/** Detiene al test que ya terminó (p. ej. por timeout): si siguiera, actuaría sobre el siguiente. */
function assertRunning(clock: Clock | undefined): asserts clock is Clock {
  if (!clock || clock !== current) {
    throw new Error('Reloj simulado: el test ya terminó o su archivo no llama a installSimulatedClock().');
  }
}

/**
 * Reloj simulado en cada test del archivo. Solo avanza cuando la prueba espera: el límite de 1 s de `findBy` y `waitFor` no depende de
 * lo cargado que esté el equipo, y las esperas entre consultas no gastan tiempo real.
 *
 * Un test que agota su tiempo sigue ejecutándose. Antes de quitar el reloj se termina lo que tuviera a medias; si no, su `act` abierto
 * impediría que React ejecutara los efectos de los tests siguientes, y su `waitFor` no acabaría nunca.
 *
 * Límite conocido: un `act` propio que espere una promesa que nunca se resuelve no se puede cerrar desde aquí, y sí arrastra al siguiente.
 */
export function installSimulatedClock({ now }: { now?: Date } = {}) {
  beforeEach(() => {
    // `Intl` real: las pruebas sustituyen la zona horaria del navegador en su prototipo.
    jest.useFakeTimers({ now, doNotFake: ['nextTick', 'queueMicrotask', 'Intl' as 'nextTick'] });
    current = { settling: new Set() };
  });
  afterEach(async () => {
    const settling = [...(current?.settling ?? [])];
    current = undefined;
    try {
      await Promise.allSettled(settling);
      // Síncrono: la variante asíncrona espera un temporizador real por cada uno simulado, y lo pagarían todos los tests.
      jest.advanceTimersByTime(ASYNC_UTIL_TIMEOUT);
    } finally {
      jest.useRealTimers();
    }
    // Un `waitFor` empezado mientras tanto se rinde al ver que el reloj ya no es el suyo.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/**
 * `user-event` con ese reloj, si está instalado. `nextTick` deja terminar las promesas pendientes (p. ej. la respuesta del mock) antes de
 * seguir.
 */
export function setupUser() {
  const clock = current;
  return clock
    ? userEvent.setup({
        advanceTimers: async (ms) => {
          assertRunning(clock);
          jest.advanceTimersByTime(ms);
          await new Promise<void>((resolve) => process.nextTick(resolve));
        },
      })
    : userEvent.setup();
}

/** Ejecuta `action` y deja que TanStack Query avise a React, que con este reloj no ocurre hasta que avanza. */
export async function settle(action: () => unknown, ms = 0) {
  const clock = current;
  assertRunning(clock);
  const pending = Promise.resolve(
    act(async () => {
      action();
      await jest.advanceTimersByTimeAsync(ms);
    }),
  );
  clock.settling.add(pending);
  try {
    await pending;
  } finally {
    clock.settling.delete(pending);
  }
  assertRunning(clock);
}
