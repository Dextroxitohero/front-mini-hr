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
