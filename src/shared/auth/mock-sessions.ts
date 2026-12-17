import type { Session } from './types';

/**
 * Identidades mock para desarrollo (sin contraseñas ni tokens). Solo se ofrecen fuera de
 * production y desaparecen cuando exista el flujo real de 02-auth.
 */
export const MOCK_SESSIONS = {
  superadmin: {
    userId: 'mock-superadmin',
    displayName: 'SuperAdmin (mock)',
    scope: 'platform',
    roles: ['superadmin'],
    tenantId: null,
  },
  tenantAdmin: {
    userId: 'mock-tenant-admin',
    displayName: 'Admin de tenant (mock)',
    scope: 'tenant',
    roles: ['tenant_admin'],
    tenantId: 'mock-tenant',
  },
  employee: {
    userId: 'mock-employee',
    displayName: 'Empleado (mock)',
    scope: 'self',
    roles: ['employee'],
    tenantId: 'mock-tenant',
  },
} as const satisfies Record<string, Session>;

export type MockSessionId = keyof typeof MOCK_SESSIONS;

export function isMockSessionId(value: unknown): value is MockSessionId {
  return typeof value === 'string' && Object.hasOwn(MOCK_SESSIONS, value);
}
