import { AVAILABLE_MOCK_SESSIONS } from '@/shared/auth/mock-availability';
import { createMockRbacApi, listMockMemberships } from '../mocks/mock-rbac-api';

/**
 * Fábrica del adaptador mock de 05-rbac incluida en este bundle, o `null` si el build es de
 * production (FE-05-001-FIX).
 *
 * Reutiliza la puerta de build de FE-01-FIX-01: `AVAILABLE_MOCK_SESSIONS` es la constante
 * `import.meta.env.VITE_APP_ENV === 'production' ? null : MOCK_SESSIONS`, que Vite reduce a un
 * literal. Con `VITE_APP_ENV=production` vale `null`, esta condición queda constante y Rollup elimina
 * `createMockRbacApi` y los fixtures RBAC del bundle por tree-shaking. Así no hay una segunda lectura
 * de `import.meta` (que Jest CJS no soporta) y "datos mock en el bundle" tiene una sola fuente.
 *
 * El código de la app debe obtener el adaptador mock **solo** desde aquí, nunca importando
 * `../mocks` directamente, o los fixtures volverían a entrar en el bundle de production.
 * En Jest las pruebas del build de production sustituyen este módulo con `jest.doMock`.
 */
export const AVAILABLE_MOCK_RBAC_API: typeof createMockRbacApi | null =
  AVAILABLE_MOCK_SESSIONS === null ? null : createMockRbacApi;

/** Membresías mock (FE-05-004) tras la misma puerta: `null` en production, donde no hay de dónde listarlas todavía. */
export const AVAILABLE_MOCK_MEMBERSHIPS: typeof listMockMemberships | null =
  AVAILABLE_MOCK_SESSIONS === null ? null : listMockMemberships;
