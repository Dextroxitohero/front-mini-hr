import { render } from '@testing-library/react';
import { buildPage, createFetchMock, mockJsonResponse, mockRawResponse } from '@/shared/api/testing';
import { MOCK_SESSIONS, SessionProvider } from '@/shared/auth';
import { AuditApiProvider, useAuditApi, type AuditApi, type AuditApiProviderProps } from '..';
import type { createMockAuditApi } from '../mocks';

type Factory = typeof createMockAuditApi;
type Gate = { AVAILABLE_MOCK_AUDIT_API: Factory | null };

// Mismo control que rbac/__tests__/mock-gate.test.tsx: la puerta se sustituye por un objeto mutable.
jest.mock('../context/mock-availability', () => ({ AVAILABLE_MOCK_AUDIT_API: null }));
const gate = jest.requireMock<Gate>('../context/mock-availability');
const { createMockAuditApi: realFactory } =
  jest.requireActual<typeof import('../mocks')>('../mocks');

describe('puerta de build del mock de auditoría (módulo real)', () => {
  it.each(['production', 'staging'])('build de %s', (env) => {
    jest.isolateModules(() => {
      const shared = jest.requireMock<{ AVAILABLE_MOCK_SESSIONS: typeof MOCK_SESSIONS | null }>('@/shared/auth/mock-availability');
      shared.AVAILABLE_MOCK_SESSIONS = env === 'production' ? null : MOCK_SESSIONS;
      const actual = jest.requireActual<Gate>('../context/mock-availability');
      const mocks = jest.requireActual<typeof import('../mocks')>('../mocks');
      expect(actual.AVAILABLE_MOCK_AUDIT_API).toBe(env === 'production' ? null : mocks.createMockAuditApi);
    });
  });
});

describe('AuditApiProvider según la puerta', () => {
  const originalFetch = globalThis.fetch;
  let calls: ReturnType<typeof createFetchMock>['calls'];

  beforeEach(() => {
    const mock = createFetchMock(mockJsonResponse(buildPage([])));
    calls = mock.calls;
    globalThis.fetch = mock.fetch as unknown as typeof globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    gate.AVAILABLE_MOCK_AUDIT_API = null;
  });

  function provided(props: Omit<AuditApiProviderProps, 'children'> = {}): AuditApi {
    let api: AuditApi | undefined;
    function Probe() {
      const current = useAuditApi();
      return <button ref={() => void (api = current)} />;
    }
    render(
      <SessionProvider initialSession={MOCK_SESSIONS.tenantAdmin}>
        <AuditApiProvider {...props}>
          <Probe />
        </AuditApiProvider>
      </SessionProvider>,
    );
    return api!;
  }

  it.each([undefined, 'mock'] as const)('production con source=%s: siempre REST, nunca datos ficticios', async (source) => {
    await expect(provided({ source }).listEvents()).resolves.toEqual(buildPage([]));
    expect(calls[0]!.url).toBe('http://localhost:3000/api/v1/audit-events');
  });

  it('production: la exportación también va al Gateway', async () => {
    const csv = createFetchMock(mockRawResponse('occurredAt\r\n', { headers: { 'Content-Type': 'text/csv; charset=utf-8' } }));
    globalThis.fetch = csv.fetch as unknown as typeof globalThis.fetch;
    await expect(provided().exportEvents()).resolves.toBe('occurredAt\r\n');
    expect(csv.calls[0]!.url).toBe('http://localhost:3000/api/v1/audit-events/export');
  });

  it('staging: mock por defecto, sin llamar al Gateway', async () => {
    gate.AVAILABLE_MOCK_AUDIT_API = realFactory;
    expect((await provided().listEvents()).items).toHaveLength(20);
    expect(calls).toHaveLength(0);
  });

  it('staging con source="real": REST', async () => {
    gate.AVAILABLE_MOCK_AUDIT_API = realFactory;
    await provided({ source: 'real' }).listEvents();
    expect(calls).toHaveLength(1);
  });

  it('un adaptador explícito tiene prioridad', () => {
    const api = realFactory({ session: null });
    expect(provided({ api })).toBe(api);
  });

  it('useAuditApi fuera del provider lanza', () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    function Orphan() {
      useAuditApi();
      return null;
    }
    expect(() => render(<Orphan />)).toThrow('AuditApiProvider');
  });
});
