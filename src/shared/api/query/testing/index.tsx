/**
 * Utilidades de prueba de TanStack Query (FE-01-005). No importar desde código de producción.
 * Se combinan con los mocks de `@/shared/api/testing` (FE-01-007) vía `createTestApi`.
 */
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render, renderHook, type RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { createApiClient, type ApiClient } from '../../client';
import { createFetchMock, type FetchMock } from '../../testing';
import { createQueryClient, type CreateQueryClientOptions } from '../query-client';

/**
 * QueryClient de prueba: misma política de errores globales que producción, pero sin reintentos
 * (queries ni mutaciones), `gcTime` 0 y `staleTime` 0 para que cada prueba sea determinista.
 * Por defecto los toasts van a un `jest.fn()` (pásalo en `notifyError` para inspeccionarlo).
 */
export function createTestQueryClient(options: CreateQueryClientOptions = {}): QueryClient {
  const client = createQueryClient({ notifyError: jest.fn(), ...options });
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retry: false, gcTime: 0, staleTime: 0 },
    mutations: { ...defaults.mutations, retry: false, gcTime: 0 },
  });
  return client;
}

/** Wrapper para `render`/`renderHook` de RTL. */
export function createQueryWrapper(client: QueryClient) {
  return function QueryTestWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

export interface QueryRenderOptions extends Omit<RenderOptions, 'wrapper'> {
  queryClient?: QueryClient;
}

/** `render` de RTL dentro de un `QueryClientProvider` (nuevo `createTestQueryClient()` por defecto). */
export function renderWithQueryClient(ui: ReactElement, { queryClient = createTestQueryClient(), ...options }: QueryRenderOptions = {}) {
  return { queryClient, ...render(ui, { ...options, wrapper: createQueryWrapper(queryClient) }) };
}

/** `renderHook` de RTL dentro de un `QueryClientProvider`. */
export function renderHookWithQueryClient<Result>(hook: () => Result, { queryClient = createTestQueryClient() }: { queryClient?: QueryClient } = {}) {
  return { queryClient, ...renderHook(hook, { wrapper: createQueryWrapper(queryClient) }) };
}

export interface TestApi extends FetchMock {
  api: ApiClient;
}

/** Cliente REST contra `https://gw.test` con `createFetchMock` (sin red real). */
export function createTestApi(...responses: Parameters<typeof createFetchMock>): TestApi {
  const mock = createFetchMock(...responses);
  return { ...mock, api: createApiClient({ baseUrl: 'https://gw.test', fetch: mock.fetch }) };
}
