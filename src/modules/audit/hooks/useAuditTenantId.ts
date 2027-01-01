import { useSession } from '@/shared/auth';

/**
 * `tenantId` que llevan los eventos visibles para la sesión (spec regla 6): el suyo en tenant y `null` en plataforma.
 * `undefined` si la sesión no tiene un ámbito con auditoría.
 */
export function useAuditTenantId(): string | null | undefined {
  const { session } = useSession();
  if (session?.scope === 'platform') {
    return null;
  }
  return session?.scope === 'tenant' ? (session.tenantId ?? undefined) : undefined;
}
