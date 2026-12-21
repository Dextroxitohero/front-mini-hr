import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { createFetchMock, mockJsonResponse } from '@/shared/api/testing';
import { MOCK_SESSIONS, SessionProvider, type Session } from '@/shared/auth';
import { RbacApiProvider, RolesPage } from '..';
import type { createMockRbacApi } from '../mocks';

type MockFactory = typeof createMockRbacApi;

// Puerta de build del módulo (FE-05-001-FIX). Se sustituye por un objeto mutable para simular un
// build de production (`null`) o de development/staging (fábrica real envuelta en un spy).
jest.mock('../context/mock-availability', () => ({ AVAILABLE_MOCK_RBAC_API: null }));
const gate = jest.requireMock<{ AVAILABLE_MOCK_RBAC_API: MockFactory | null }>('../context/mock-availability');
const { createMockRbacApi: realFactory } = jest.requireActual<typeof import('../mocks')>('../mocks');

function renderPage(session: Session, source?: 'mock' | 'real') {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <SessionProvider initialSession={session}>
        <RbacApiProvider source={source}>
          <RolesPage />
        </RbacApiProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

describe('puerta de build del mock RBAC (módulo real)', () => {
  it.each([
    ['production', null],
    ['development/staging', 'fábrica'],
  ] as const)('con un build %s expone %s', (_label, expected) => {
    jest.isolateModules(() => {
      // Registro aislado: se muta la sustitución de src/test/setup.ts antes de evaluar la puerta RBAC.
      const shared = jest.requireMock<{ AVAILABLE_MOCK_SESSIONS: typeof MOCK_SESSIONS | null }>(
        '@/shared/auth/mock-availability',
      );
      shared.AVAILABLE_MOCK_SESSIONS = expected === null ? null : MOCK_SESSIONS;
      const actual = jest.requireActual<{ AVAILABLE_MOCK_RBAC_API: MockFactory | null }>('../context/mock-availability');
      const mocks = jest.requireActual<typeof import('../mocks')>('../mocks');
      if (expected === null) {
        expect(actual.AVAILABLE_MOCK_RBAC_API).toBeNull();
      } else {
        expect(actual.AVAILABLE_MOCK_RBAC_API).toBe(mocks.createMockRbacApi);
      }
    });
  });
});

describe('RbacApiProvider según la puerta de build', () => {
  const originalFetch = globalThis.fetch;
  let factory: jest.Mock<ReturnType<MockFactory>, Parameters<MockFactory>>;

  beforeEach(() => {
    factory = jest.fn(realFactory);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    gate.AVAILABLE_MOCK_RBAC_API = null;
  });

  it('build de production: usa el adaptador REST aunque RBAC_DATA_SOURCE sea mock; nunca datos ficticios', async () => {
    gate.AVAILABLE_MOCK_RBAC_API = null;
    const { fetch, calls } = createFetchMock(
      mockJsonResponse({
        userId: 'u-real',
        scope: 'tenant',
        tenantId: 't-real',
        companyIds: [],
        roles: [],
        permissions: [],
      }),
    );
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch;

    renderPage(MOCK_SESSIONS.tenantAdmin);

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(calls[0]!.url).toBe('http://localhost:3000/api/v1/permissions/effective');
    expect(screen.queryByText('Administrador')).not.toBeInTheDocument();
  });

  it('build de production con source="mock" explícito: sigue usando REST', async () => {
    gate.AVAILABLE_MOCK_RBAC_API = null;
    const { fetch, calls } = createFetchMock(
      mockJsonResponse({ userId: 'u', scope: 'self', tenantId: 't', companyIds: [], roles: [], permissions: [] }),
    );
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch;

    renderPage(MOCK_SESSIONS.tenantAdmin, 'mock');

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(calls).toHaveLength(1);
  });

  it('build de development/staging: usa el mock por defecto y no llama al Gateway', async () => {
    gate.AVAILABLE_MOCK_RBAC_API = factory;
    const { fetch, calls } = createFetchMock();
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch;

    renderPage(MOCK_SESSIONS.tenantAdmin);

    expect(await screen.findByRole('table', {}, { timeout: 3000 })).toHaveTextContent('Administrador');
    expect(factory).toHaveBeenCalledWith(expect.objectContaining({ session: MOCK_SESSIONS.tenantAdmin }));
    expect(calls).toHaveLength(0);
  });
});
