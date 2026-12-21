import type { ReactNode } from 'react';
import { SessionProvider } from '@/shared/auth';
import { QueryProvider } from './QueryProvider';
import { SessionQueryCacheGuard } from './SessionQueryCacheGuard';

/** Providers raíz: sesión (mock hasta ADR-004) → TanStack Query (+ limpieza de caché por sesión). */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <QueryProvider>
        <SessionQueryCacheGuard />
        {children}
      </QueryProvider>
    </SessionProvider>
  );
}
