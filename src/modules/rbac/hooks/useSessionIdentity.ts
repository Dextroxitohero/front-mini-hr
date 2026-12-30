import { useSession } from '@/shared/auth';

/** Identidad de sesión (usuario + ámbito + tenant): el estado de UI de una identidad nunca sobrevive a su cambio. */
export function useSessionIdentity(): string {
  const { session } = useSession();
  return session ? `${session.userId}|${session.scope}|${session.tenantId ?? ''}` : '';
}
