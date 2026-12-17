import { render, type RenderOptions } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, type ReactElement, type ReactNode } from 'react';
import { MemoryRouter, useLocation, type Location } from 'react-router';
import { SessionProvider, type Session } from '@/shared/auth';

/** Renderiza un componente y devuelve además una instancia de user-event. */
export function renderWithUser(ui: ReactElement, options?: RenderOptions) {
  return {
    user: userEvent.setup(),
    ...render(ui, options),
  };
}

export interface RenderInRouterOptions {
  /** Ruta inicial; puede incluir query string ("/app?tab=1"). */
  initialPath?: string;
  initialState?: unknown;
  session?: Session | null;
}

/** Ubicación actual del router en memoria, para aserciones. */
export interface LocationProbe {
  current: Location | undefined;
}

function LocationSpy({ onChange }: { onChange: (location: Location) => void }) {
  const location = useLocation();
  useEffect(() => {
    onChange(location);
  }, [location, onChange]);
  return null;
}

/** Renderiza `ui` dentro de MemoryRouter + SessionProvider mock y expone la ubicación actual. */
export function renderInRouter(
  ui: ReactNode,
  { initialPath = '/', initialState, session = null }: RenderInRouterOptions = {},
) {
  const probe: LocationProbe = { current: undefined };
  const url = new URL(initialPath, 'http://test.invalid');
  return {
    location: probe,
    ...renderWithUser(
      <SessionProvider initialSession={session}>
        <MemoryRouter initialEntries={[{ pathname: url.pathname, search: url.search, hash: url.hash, state: initialState }]}>
          {ui}
          <LocationSpy
            onChange={(location) => {
              probe.current = location;
            }}
          />
        </MemoryRouter>
      </SessionProvider>,
    ),
  };
}
