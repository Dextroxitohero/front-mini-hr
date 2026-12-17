import { render, type RenderOptions } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';

/**
 * Renderiza un componente y devuelve además una instancia de user-event.
 * Las tareas siguientes (router, providers) pueden ampliar este helper con wrappers.
 */
export function renderWithUser(ui: ReactElement, options?: RenderOptions) {
  return {
    user: userEvent.setup(),
    ...render(ui, options),
  };
}
