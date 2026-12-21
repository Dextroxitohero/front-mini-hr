import type { Session } from '@/shared/auth';

/**
 * Clave de identidad para aislar el caché remoto: usuario + tenant + ámbito. Sin sesión → `anonymous`.
 * Cambiar cualquiera de los tres (incluido cerrar sesión) implica un `QueryClient` nuevo.
 */
export function sessionIdentityKey(session: Session | null): string {
  return session ? `user:${session.userId}|tenant:${session.tenantId ?? '-'}|scope:${session.scope}` : 'anonymous';
}
