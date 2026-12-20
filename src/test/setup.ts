// Se ejecuta antes de cada archivo de prueba (setupFilesAfterEach en jest.config.cjs).
// Registra los matchers de DOM (toBeInTheDocument, toHaveAccessibleName, ...).
import '@testing-library/jest-dom';

// jsdom no implementa matchMedia (lo usan sonner y la sincronización de tema).
// Stub por defecto "sin coincidencias"; las pruebas pueden redefinirlo.
if (typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

// src/shared/auth/mock-availability.ts lee import.meta.env (no existe en Jest CJS). En pruebas
// se comporta como un build no-production: las sesiones mock están disponibles. Las pruebas
// del build de production lo sustituyen con jest.doMock + jest.isolateModules.
jest.mock('@/shared/auth/mock-availability', () => ({
  AVAILABLE_MOCK_SESSIONS: jest.requireActual<typeof import('@/shared/auth/mock-sessions')>('@/shared/auth/mock-sessions')
    .MOCK_SESSIONS,
}));
