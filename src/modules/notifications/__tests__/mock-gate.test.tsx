import { render } from '@testing-library/react';
import { createFetchMock, mockJsonResponse } from '@/shared/api/testing';
import { MOCK_SESSIONS, SessionProvider } from '@/shared/auth';
import { NotificationsApiProvider, useNotificationsApi, type NotificationsApi, type NotificationsApiProviderProps } from '..';
import type { createMockNotificationsApi } from '../mocks';

type Factory = typeof createMockNotificationsApi;
type Gate = { AVAILABLE_MOCK_NOTIFICATIONS_API: Factory | null };

// Mismo control que rbac/__tests__/mock-gate.test.tsx: la puerta se sustituye por un objeto mutable.
jest.mock('../context/mock-availability', () => ({ AVAILABLE_MOCK_NOTIFICATIONS_API: null }));
const gate = jest.requireMock<Gate>('../context/mock-availability');
const { createMockNotificationsApi: realFactory, MOCK_NOTIFICATION_PREFERENCES } =
  jest.requireActual<typeof import('../mocks')>('../mocks');

describe('puerta de build del mock de notificaciones (módulo real)', () => {
  it.each(['production', 'staging'])('build de %s', (env) => {
    jest.isolateModules(() => {
      const shared = jest.requireMock<{ AVAILABLE_MOCK_SESSIONS: typeof MOCK_SESSIONS | null }>('@/shared/auth/mock-availability');
      shared.AVAILABLE_MOCK_SESSIONS = env === 'production' ? null : MOCK_SESSIONS;
      const actual = jest.requireActual<Gate>('../context/mock-availability');
      const mocks = jest.requireActual<typeof import('../mocks')>('../mocks');
      expect(actual.AVAILABLE_MOCK_NOTIFICATIONS_API).toBe(env === 'production' ? null : mocks.createMockNotificationsApi);
    });
  });
});

describe('NotificationsApiProvider según la puerta', () => {
  const originalFetch = globalThis.fetch;
  let calls: ReturnType<typeof createFetchMock>['calls'];

  beforeEach(() => {
    const mock = createFetchMock(mockJsonResponse({ items: [] }));
    calls = mock.calls;
    globalThis.fetch = mock.fetch as unknown as typeof globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    gate.AVAILABLE_MOCK_NOTIFICATIONS_API = null;
  });

  function provided(props: Omit<NotificationsApiProviderProps, 'children'> = {}): NotificationsApi {
    let api: NotificationsApi | undefined;
    function Probe() {
      const current = useNotificationsApi();
      return <button ref={() => void (api = current)} />;
    }
    render(
      <SessionProvider initialSession={MOCK_SESSIONS.employee}>
        <NotificationsApiProvider {...props}>
          <Probe />
        </NotificationsApiProvider>
      </SessionProvider>,
    );
    return api!;
  }

  it.each([undefined, 'mock'] as const)('production con source=%s: siempre REST, nunca datos ficticios', async (source) => {
    await expect(provided({ source }).getPreferences()).resolves.toEqual({ items: [] });
    expect(calls[0]!.url).toBe('http://localhost:3000/api/v1/notification-preferences');
  });

  it('staging: mock por defecto, sin llamar al Gateway', async () => {
    gate.AVAILABLE_MOCK_NOTIFICATIONS_API = realFactory;
    await expect(provided().getPreferences()).resolves.toEqual({ items: MOCK_NOTIFICATION_PREFERENCES });
    expect(calls).toHaveLength(0);
  });

  it('staging con source="real": REST', async () => {
    gate.AVAILABLE_MOCK_NOTIFICATIONS_API = realFactory;
    await provided({ source: 'real' }).getPreferences();
    expect(calls).toHaveLength(1);
  });

  it('un adaptador explícito tiene prioridad', () => {
    const api = realFactory({ session: null });
    expect(provided({ api })).toBe(api);
  });

  it('useNotificationsApi fuera del provider lanza', () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    function Orphan() {
      useNotificationsApi();
      return null;
    }
    expect(() => render(<Orphan />)).toThrow('NotificationsApiProvider');
  });
});
