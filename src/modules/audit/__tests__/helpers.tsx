import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import { renderAppRoutes } from '@/app/__tests__/render-app-routes';
import { createMockError } from '@/modules/rbac/mocks';
import { setupUser } from '@/modules/rbac/__tests__/simulated-clock';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS } from '@/shared/auth';
import type { AuditApi, AuditEvent } from '..';
import * as gate from '../context/mock-availability';
import { createMockAuditApi } from '../mocks';

export const SESSION = MOCK_SESSIONS.tenantAdmin;
export const LOG = '/app/auditoria';
export const DENIED = 'No tienes permiso para ver la auditoría.';
/** Marca que solo está en los eventos cargados. */
export const ACTOR = 'actor-opaco-1';

export const EVENT: AuditEvent = {
  id: 'evt-1',
  occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
  actor: { type: 'user', id: ACTOR },
  action: 'role.permissions.update',
  resourceType: 'role',
  resourceId: 'role-1',
  tenantId: SESSION.tenantId,
  companyId: null,
  requestId: 'req-evento-1',
  outcome: 'succeeded',
  reason: null,
  changes: [{ field: 'permissions', change: 'added' }],
};

export const build = (count: number): AuditEvent[] =>
  Array.from({ length: count }, (_, index) => ({ ...EVENT, id: `evt-${index}`, requestId: `req-evento-${index}` }));
export const pageOf = (items: AuditEvent[], nextCursor: string | null = null) => ({
  items,
  page: { limit: 20, nextCursor, hasMore: nextCursor !== null },
});

export function mockApi(events?: AuditEvent[], session: Parameters<typeof createMockAuditApi>[0]['session'] = SESSION) {
  const api = createMockAuditApi({ session, ...(events && { events }) });
  return { api, list: jest.spyOn(api, 'listEvents'), get: jest.spyOn(api, 'getEvent') };
}

/** Rutas reales de la app con el adaptador de auditoría sustituido. */
export function renderAudit(api: AuditApi, path = LOG, options: Omit<Parameters<typeof renderAppRoutes>[0], 'initialPath'> = {}) {
  jest.spyOn(gate as { AVAILABLE_MOCK_AUDIT_API: () => AuditApi }, 'AVAILABLE_MOCK_AUDIT_API').mockReturnValue(api);
  return { ...renderAppRoutes({ session: SESSION, ...options, initialPath: path }), user: setupUser() };
}

/** Vuelve a la pestaña: TanStack Query revalida. */
export function refocusWindow() {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
}

export function mockBrowserTimeZone(timeZone: string) {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions;
  jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...original.call(this), timeZone };
  });
}

/** Caché que sobrevive a salir de la vista, como en la app. */
export function lastingClient() {
  const client = createTestQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, gcTime: 60_000 } });
  return client;
}

export const cached = (client: QueryClient) =>
  JSON.stringify(client.getQueryCache().findAll({ queryKey: ['audit-log'] }).map((query) => query.state.data ?? null));

/**
 * Con `hidden`, Testing Library no calcula los estilos de cada elemento y sus ancestros: es varias veces más rápido, y estas consultas
 * se repiten en casi todos los tests, que con el equipo cargado superaban los 5 s. Que la tabla y los controles
 * sean accesibles se comprueba en `AuditLog.test.tsx`.
 */
const FAST = { hidden: true } as const;
export const main = () => within(screen.getByRole('main', FAST));
export const findTable = () => screen.findByRole('table', { name: 'Eventos de auditoría', ...FAST });
export const rows = (table: HTMLElement) => within(table).getAllByRole('row', FAST).slice(1);
export const cells = (row: HTMLElement) => within(row).getAllByRole('cell', FAST).map((cell) => cell.textContent);
export const loadMore = () => main().getByRole('button', { name: 'Cargar más', ...FAST });
export const forbidden = () => createMockError({ status: 403, code: 'FORBIDDEN' });
export const unauthenticated = () =>
  createMockError({ status: 401, code: 'UNAUTHENTICATED', requestId: 'req-401', message: 'Tu sesión no es válida.' });
export const unavailable = () => createMockError({ status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-503' });
export const failure = (requestId: string) => createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId });
