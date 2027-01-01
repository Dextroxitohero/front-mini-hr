import { AVAILABLE_MOCK_SESSIONS } from '@/shared/auth/mock-availability';
import { createMockAuditApi } from '../mocks/mock-audit-api';

/**
 * Fábrica del adaptador mock, o `null` en un build de production. Misma puerta que `rbac/context/mock-availability.ts`: Rollup
 * elimina la fábrica y sus fixtures. El código de la app debe obtener el mock **solo** desde aquí, nunca importando `../mocks`.
 */
export const AVAILABLE_MOCK_AUDIT_API: typeof createMockAuditApi | null =
  AVAILABLE_MOCK_SESSIONS === null ? null : createMockAuditApi;
