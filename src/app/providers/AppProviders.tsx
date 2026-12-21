import type { ReactNode } from 'react';
import { SessionProvider } from '@/shared/auth';
import { SessionScopedQueryProvider } from './SessionScopedQueryProvider';

/** Providers raíz: sesión (mock hasta ADR-004) → TanStack Query con un cliente por identidad. */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <SessionScopedQueryProvider>{children}</SessionScopedQueryProvider>
    </SessionProvider>
  );
}
