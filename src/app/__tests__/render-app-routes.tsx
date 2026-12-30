import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { AppRoutes } from '@/app/router';
import type { RbacApi } from '@/modules/rbac';
import * as gate from '@/modules/rbac/context/mock-availability';
import type { createMockRbacApi } from '@/modules/rbac/mocks';
import { createTestQueryClient } from '@/shared/api/query/testing';
import type { Session } from '@/shared/auth';
import { renderInRouter, type RenderInRouterOptions } from '@/test/render';

export interface RenderAppRoutesOptions extends RenderInRouterOptions {
  queryClient?: QueryClient;
  /** Contenido adicional dentro de la sesión y del QueryClient. */
  extra?: ReactNode;
}

/** Árbol de rutas real, con TanStack Query como en la app. */
export function renderAppRoutes({ queryClient = createTestQueryClient(), extra, ...options }: RenderAppRoutesOptions = {}) {
  return {
    queryClient,
    ...renderInRouter(
      <QueryClientProvider client={queryClient}>
        {extra}
        <AppRoutes />
      </QueryClientProvider>,
      options,
    ),
  };
}

/** Sustituye el adaptador que crea el `RbacApiProvider` de la app. Devuelve la fábrica, para contar cuántos se crean. */
export function provideRbacApi(create: (session: Session | null) => RbacApi) {
  return jest
    .spyOn(gate as { AVAILABLE_MOCK_RBAC_API: typeof createMockRbacApi }, 'AVAILABLE_MOCK_RBAC_API')
    .mockImplementation(({ session }) => create(session));
}
