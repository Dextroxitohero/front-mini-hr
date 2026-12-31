import { AVAILABLE_MOCK_SESSIONS } from '@/shared/auth/mock-availability';
import { createMockNotificationsApi } from '../mocks/mock-notifications-api';

/**
 * Fábrica del adaptador mock, o `null` en un build de production. Misma puerta que `rbac/context/mock-availability.ts`:
 * `AVAILABLE_MOCK_SESSIONS` se reduce a un literal en el build y Rollup elimina la fábrica y sus fixtures.
 * El código de la app debe obtener el mock **solo** desde aquí, nunca importando `../mocks`.
 */
export const AVAILABLE_MOCK_NOTIFICATIONS_API: typeof createMockNotificationsApi | null =
  AVAILABLE_MOCK_SESSIONS === null ? null : createMockNotificationsApi;
