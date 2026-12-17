import { useMemo, useState, type ReactNode } from 'react';
import { SessionContext, type SessionContextValue } from './session-context';
import type { Session } from './types';

export interface SessionProviderProps {
  /** Sesión inicial (útil en pruebas). Por defecto, sin sesión. */
  initialSession?: Session | null;
  children: ReactNode;
}

/**
 * Proveedor de sesión **mock** en memoria. No persiste nada (ni localStorage ni cookies):
 * al recargar se pierde. La sesión real (cookie HttpOnly del backend) llega con 02-auth.
 * No se guarda en Zustand porque la sesión es estado del servidor (spec 01-foundation).
 */
export function SessionProvider({ initialSession = null, children }: SessionProviderProps) {
  const [session, setSession] = useState<Session | null>(initialSession);

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      signIn: setSession,
      signOut: () => setSession(null),
    }),
    [session],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
