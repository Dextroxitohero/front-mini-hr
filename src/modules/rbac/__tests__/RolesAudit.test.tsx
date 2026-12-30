import { QueryClientProvider } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AppRoutes } from '@/app/router';
import { createTestQueryClient, renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider, type Session } from '@/shared/auth';
import { renderInRouter } from '@/test/render';
import { RbacApiProvider, RolesAuditPage, RolesPage, auditActionLabel, type AuditEvent, type RbacApi } from '..';
import {
  MOCK_AUDIT_EVENTS,
  MOCK_OTHER_TENANT_ID,
  MOCK_TENANT_ID,
  createMockError,
  createMockRbacApi,
  deriveAuthorizationContext,
  type MockRbacApiOptions,
} from '../mocks';

const SESSION = MOCK_SESSIONS.tenantAdmin;
const TABLE = 'Cambios de roles, permisos y asignaciones';
const DENIED = 'No tienes permiso para ver la auditoría.';

const EVENT: AuditEvent = {
  id: 'ev-1',
  occurredAt: '2026-12-16T03:30:05.000Z',
  actorId: 'actor-opaco-1',
  action: 'role.permissions.replaced',
  resourceType: 'role',
  resourceId: 'rol-opaco-1',
  tenantId: MOCK_TENANT_ID,
  requestId: 'req-ev-1',
};

const buildEvents = (count: number): AuditEvent[] =>
  Array.from({ length: count }, (_, index) => ({ ...EVENT, id: `ev-${index}`, requestId: `req-ev-${index}` }));

const pageOf = (items: AuditEvent[], nextCursor: string | null = null) => ({
  items,
  page: { limit: 20, nextCursor, hasMore: nextCursor !== null },
});

function mockApi(options: Partial<MockRbacApiOptions> = {}) {
  const api = createMockRbacApi({ session: SESSION, ...options });
  jest.spyOn(api, 'listAuditEvents');
  return api;
}

function renderAudit(api: RbacApi, session: Session | null = SESSION, ui = <RolesAuditPage />) {
  return {
    user: userEvent.setup(),
    ...renderWithQueryClient(
      <MemoryRouter>
        <SessionProvider initialSession={session}>
          <RbacApiProvider api={api}>{ui}</RbacApiProvider>
        </SessionProvider>
      </MemoryRouter>,
    ),
  };
}

/** Zona del navegador, de donde sale hoy la de la sesión. */
function mockBrowserTimeZone(timeZone: string) {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions;
  jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...original.call(this), timeZone };
  });
}

const findTable = () => screen.findByRole('table', { name: TABLE });
const bodyRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1);
const cellTexts = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent);

describe('RolesAuditPage: contenido', () => {
  it('muestra fecha, actor, acción, recurso y requestId, y pide solo eventos de roles', async () => {
    mockBrowserTimeZone('America/Mexico_City');
    const api = mockApi({ auditEvents: [EVENT] });
    renderAudit(api);

    const table = await findTable();
    expect(screen.getByRole('heading', { level: 1, name: 'Auditoría de roles' })).toBeInTheDocument();
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Fecha',
      'Actor',
      'Acción',
      'Recurso',
      'Folio (requestId)',
    ]);
    expect(cellTexts(bodyRows(table)[0]!).slice(1)).toEqual([
      'actor-opaco-1',
      'Permisos del rol reemplazados',
      'Rol rol-opaco-1',
      'req-ev-1',
    ]);
    expect(api.listAuditEvents).toHaveBeenCalledTimes(1);
    expect(api.listAuditEvents).toHaveBeenCalledWith(
      { resourceType: 'role', limit: 20 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('no pinta ningún campo fuera del tipo', async () => {
    const api = mockApi();
    const extra = { ...EVENT, actorEmail: 'ana@example.invalid', body: { permissionKeys: ['medical-records:read'] } };
    jest.mocked(api.listAuditEvents).mockResolvedValue(pageOf([extra]));
    const { container } = renderAudit(api);

    await findTable();
    expect(container.innerHTML).not.toMatch(/example\.invalid|medical-records/);
  });

  it.each([
    ['role.created', 'Rol creado'],
    ['role.updated', 'Rol editado'],
    ['role.deleted', 'Rol eliminado'],
    ['role.permissions.replaced', 'Permisos del rol reemplazados'],
    ['role-assignment.created', 'Rol asignado'],
    ['role-assignment.deleted', 'Asignación de rol revocada'],
    ['role.archived', 'role.archived'],
    ['constructor', 'constructor'],
  ])('acción %s → «%s»', (action, label) => {
    expect(auditActionLabel(action)).toBe(label);
  });

  it('una acción, un tipo de recurso o una fecha que no conoce no rompen la vista', async () => {
    const odd = { ...EVENT, action: 'role.archived', resourceType: 'role-template', occurredAt: 'ayer' };
    const api = mockApi();
    jest.mocked(api.listAuditEvents).mockResolvedValue(pageOf([odd]));
    renderAudit(api);

    expect(cellTexts(bodyRows(await findTable())[0]!)).toEqual([
      'Fecha no disponible',
      'actor-opaco-1',
      'role.archived',
      'role-template rol-opaco-1',
      'req-ev-1',
    ]);
  });
});

describe('RolesAuditPage: zona horaria', () => {
  // El instante es 16 de diciembre en UTC y todavía 15 en México y Tijuana.
  it.each([
    ['America/Mexico_City', 'America/Mexico_City', /^15 dic 2026.*9:30:05/],
    ['America/Tijuana', 'America/Tijuana', /^15 dic 2026.*7:30:05/],
    ['UTC', 'UTC', /^16 dic 2026.*3:30:05/],
    ['Etc/GMT+6 (no admitida por el contrato)', 'UTC', /^16 dic 2026.*3:30:05/],
  ])('%s: fechas en %s', async (browser, applied, expected) => {
    mockBrowserTimeZone(browser.split(' ')[0]!);
    renderAudit(mockApi({ auditEvents: [EVENT] }));

    const time = within(await findTable()).getByText(expected);
    expect(time).toHaveAttribute('datetime', EVENT.occurredAt);
    expect(time).toHaveAttribute('title', `${EVENT.occurredAt} (${applied})`);
    expect(screen.getByText(`Fechas en la zona horaria ${applied}.`)).toBeInTheDocument();
  });
});

describe('RolesAuditPage: estados', () => {
  it('carga: primero los permisos y después la lista', async () => {
    renderAudit(mockApi());
    expect(screen.getByRole('status')).toHaveTextContent('Cargando permisos…');
    expect(await screen.findByText('Cargando cambios de roles, permisos y asignaciones…')).toBeInTheDocument();
    expect(await findTable()).toBeInTheDocument();
  });

  it('vacío', async () => {
    renderAudit(mockApi({ auditEvents: [] }));
    expect(await screen.findByText('No hay cambios registrados')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
  });

  it('error: mensaje seguro, folio y reintento sin perder el foco', async () => {
    const api = mockApi({ auditEvents: [EVENT] });
    jest
      .mocked(api.listAuditEvents)
      .mockRejectedValueOnce(createMockError({ status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-audit-503' }));
    const { user } = renderAudit(api);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('El servicio no está disponible.');
    expect(alert).toHaveTextContent('req-audit-503');
    expect(alert).not.toHaveTextContent('Auditoría no disponible');

    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await findTable()).toBeInTheDocument();
    expect(api.listAuditEvents).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Eventos de auditoría' })).toHaveFocus();
  });

  it.each([
    [404, 'NOT_FOUND'],
    [501, 'INTERNAL_ERROR'],
  ] as const)('%i: «Auditoría no disponible», distinto del error genérico y sin reintento', async (status, code) => {
    renderAudit(mockApi({ failures: { listAuditEvents: { status, code, requestId: `req-${status}` } } }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Auditoría no disponible');
    expect(alert).toHaveTextContent(`req-${status}`);
    expect(alert).not.toHaveTextContent('Algo salió mal');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('una recarga fallida conserva los eventos y avisa de que pueden estar desactualizados', async () => {
    const api = mockApi({ auditEvents: [EVENT] });
    const { user, queryClient } = renderAudit(api);
    await findTable();

    jest.mocked(api.listAuditEvents).mockRejectedValueOnce(createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-re' }));
    await act(() => queryClient.invalidateQueries({ queryKey: ['rbac-audit-events'] }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos actualizar la auditoría');
    expect(await findTable()).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});

describe('RolesAuditPage: paginación por cursor', () => {
  it('«Cargar más» pide la página siguiente con el cursor y añade sus filas', async () => {
    const api = mockApi({ auditEvents: buildEvents(25) });
    const { user } = renderAudit(api);
    const table = await findTable();
    expect(bodyRows(table)).toHaveLength(20);

    await user.click(screen.getByRole('button', { name: 'Cargar más' }));
    await waitFor(() => expect(bodyRows(table)).toHaveLength(25));
    expect(api.listAuditEvents).toHaveBeenLastCalledWith(
      { resourceType: 'role', limit: 20, cursor: 'mock-cursor:20' },
      expect.anything(),
    );
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
  });

  it('si falla la página siguiente conserva las filas, muestra el folio y reintenta', async () => {
    const api = mockApi({ auditEvents: buildEvents(25) });
    const { user } = renderAudit(api);
    const table = await findTable();

    jest.mocked(api.listAuditEvents).mockRejectedValueOnce(createMockError({ status: 502, code: 'UPSTREAM_ERROR', requestId: 'req-502' }));
    await user.click(screen.getByRole('button', { name: 'Cargar más' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos cargar más eventos');
    expect(alert).toHaveTextContent('req-502');
    expect(bodyRows(table)).toHaveLength(20);

    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(bodyRows(table)).toHaveLength(25));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('RolesAuditPage: acceso', () => {
  const context = deriveAuthorizationContext(SESSION);

  it.each([
    ['sin audit:read', SESSION, { ...context, permissions: context.permissions.filter((key) => key !== 'audit:read') }],
    ['contexto de plataforma con audit:read', SESSION, { ...context, scope: 'platform' as const, tenantId: null }],
    ['contexto self con audit:read', SESSION, { ...context, scope: 'self' as const }],
    ['contexto sin tenant', SESSION, { ...context, tenantId: null }],
    ['contexto de otro tenant', SESSION, { ...context, tenantId: MOCK_OTHER_TENANT_ID }],
    ['sesión sin tenant', { ...SESSION, tenantId: null }, context],
    ['sesión de plataforma', MOCK_SESSIONS.superadmin, context],
    ['sin sesión', null, context],
  ])('%s: acceso restringido y no pide la lista', async (_label, session, effective) => {
    const api = mockApi();
    jest.spyOn(api, 'getEffectivePermissions').mockResolvedValue(effective);
    renderAudit(api, session);

    expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    expect(screen.queryByRole('group', { name: 'Eventos de auditoría' })).not.toBeInTheDocument();
    expect(api.listAuditEvents).not.toHaveBeenCalled();
  });

  it('un 403 de la lista oculta también las filas ya cargadas', async () => {
    const api = mockApi({ auditEvents: buildEvents(25) });
    const { user } = renderAudit(api);
    await findTable();

    jest.mocked(api.listAuditEvents).mockRejectedValueOnce(createMockError({ status: 403, code: 'FORBIDDEN' }));
    await user.click(screen.getByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('un evento de otro tenant no se pinta aunque el backend lo envíe', async () => {
    const api = mockApi();
    const foreign = { ...EVENT, id: 'ev-ajeno', actorId: 'actor-ajeno', tenantId: MOCK_OTHER_TENANT_ID };
    jest.mocked(api.listAuditEvents).mockResolvedValue(pageOf([foreign, EVENT]));
    renderAudit(api);

    expect(bodyRows(await findTable())).toHaveLength(1);
    expect(screen.queryByText('actor-ajeno')).not.toBeInTheDocument();
  });

  it('una página entera de otro tenant no se presenta como el final del registro', async () => {
    const api = mockApi();
    jest
      .mocked(api.listAuditEvents)
      .mockResolvedValueOnce(pageOf([{ ...EVENT, tenantId: MOCK_OTHER_TENANT_ID }], 'c2'))
      .mockResolvedValueOnce(pageOf([EVENT]));
    const { user } = renderAudit(api);

    expect(await screen.findByText(/Carga más para seguir buscando/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cargar más' }));
    expect(bodyRows(await findTable())).toHaveLength(1);
  });
});

describe('enlace «Ver auditoría» en RolesPage', () => {
  it('con audit:read lleva a la vista; sin él no aparece', async () => {
    const { unmount } = renderAudit(mockApi(), SESSION, <RolesPage />);
    expect(await screen.findByRole('link', { name: 'Ver auditoría' })).toHaveAttribute('href', '/app/roles/auditoria');
    unmount();

    const api = mockApi();
    jest.spyOn(api, 'getEffectivePermissions').mockResolvedValue({ ...deriveAuthorizationContext(SESSION), permissions: ['roles:read'] });
    renderAudit(api, SESSION, <RolesPage />);
    await screen.findByRole('table');
    expect(screen.queryByRole('link', { name: 'Ver auditoría' })).not.toBeInTheDocument();
  });

  it('en plataforma no aparece', async () => {
    renderAudit(createMockRbacApi({ session: MOCK_SESSIONS.superadmin }), MOCK_SESSIONS.superadmin, <RolesPage />);
    await screen.findByRole('table');
    expect(screen.queryByRole('link', { name: 'Ver auditoría' })).not.toBeInTheDocument();
  });
});

describe('ruta /app/roles/auditoria', () => {
  const renderRoute = (path: string, session: Session) =>
    renderInRouter(
      <QueryClientProvider client={createTestQueryClient()}>
        <AppRoutes />
      </QueryClientProvider>,
      { initialPath: path, session },
    );

  it('se llega desde Roles, sin entrada en el menú, y se puede volver', async () => {
    const { user, location } = renderRoute('/app/roles', SESSION);
    const link = await screen.findByRole('link', { name: 'Ver auditoría' }, { timeout: 3000 });
    expect(within(screen.getByRole('navigation', { name: 'Navegación de Empresa' })).queryByText(/auditoría/i)).not.toBeInTheDocument();

    await user.click(link);
    expect(location.current?.pathname).toBe('/app/roles/auditoria');
    const table = await screen.findByRole('table', { name: TABLE }, { timeout: 3000 });
    expect(table).toHaveTextContent('Asignación de rol revocada');
    expect(table).toHaveTextContent('role.archived');

    await user.click(screen.getByRole('link', { name: 'Volver a roles' }));
    expect(location.current?.pathname).toBe('/app/roles');
  });

  it.each(['superadmin', 'employee'] as const)('%s no puede entrar', async (id) => {
    renderRoute('/app/roles/auditoria', MOCK_SESSIONS[id]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(screen.queryByRole('heading', { name: 'Auditoría de roles' })).not.toBeInTheDocument();
  });

  it('en /admin no existe', async () => {
    renderRoute('/admin/roles/auditoria', MOCK_SESSIONS.superadmin);
    expect(await screen.findByRole('navigation', { name: /Navegación/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Auditoría de roles' })).not.toBeInTheDocument();
  });
});

describe('mock de GET /audit-events', () => {
  it('lista solo el tenant de la sesión, de más reciente a más antiguo, y pagina', async () => {
    const api = createMockRbacApi({ session: SESSION });
    const first = await api.listAuditEvents({ resourceType: 'role' });
    const second = await api.listAuditEvents({ resourceType: 'role', cursor: first.page.nextCursor! });
    const items = [...first.items, ...second.items];
    expect(first.items).toHaveLength(20);
    expect(second.page).toEqual({ limit: 20, nextCursor: null, hasMore: false });
    expect(items).toHaveLength(MOCK_AUDIT_EVENTS.length - 1);
    expect(items.every((event) => event.tenantId === MOCK_TENANT_ID)).toBe(true);
    const dates = items.map((event) => event.occurredAt);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it.each(['superadmin', 'employee'] as const)('%s: 403', async (id) => {
    await expect(createMockRbacApi({ session: MOCK_SESSIONS[id] }).listAuditEvents({ resourceType: 'role' })).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });

  it('limit inválido: 400', async () => {
    await expect(createMockRbacApi({ session: SESSION }).listAuditEvents({ resourceType: 'role', limit: 101 })).rejects.toMatchObject({
      status: 400,
      details: [{ field: 'limit', issue: 'out_of_range' }],
    });
  });
});
