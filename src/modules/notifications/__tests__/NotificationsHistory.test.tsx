import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import { provideRbacApi, renderAppRoutes } from '@/app/__tests__/render-app-routes';
import { createMockError, createMockRbacApi, deriveAuthorizationContext } from '@/modules/rbac/mocks';
import { installSimulatedClock, settle, setupUser } from '@/modules/rbac/__tests__/simulated-clock';
import { shouldRetryQuery } from '@/shared/api/query';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';
import type { NotificationMessage, NotificationsApi } from '..';
import * as gate from '../context/mock-availability';
import { createMockNotificationsApi } from '../mocks';

installSimulatedClock();

const SESSION = MOCK_SESSIONS.tenantAdmin;
const HISTORY = '/app/notificaciones/historial';
const DENIED = 'No tienes permiso para ver las notificaciones.';
const RECIPIENT = 'q***@e***.com';

const MESSAGE: NotificationMessage = {
  id: 'msg-1',
  channel: 'email',
  eventType: 'invitation',
  templateCode: 'invitation-tpl',
  templateVersion: 3,
  recipient: RECIPIENT,
  status: 'delivered',
  retryable: false,
  attempts: 2,
  createdAt: '2026-12-16T03:30:05.000Z',
  sentAt: '2026-12-16T03:31:05.000Z',
  deliveredAt: '2026-12-16T03:32:05.000Z',
};

const build = (count: number): NotificationMessage[] => Array.from({ length: count }, (_, index) => ({ ...MESSAGE, id: `msg-${index}` }));
const pageOf = (items: NotificationMessage[], nextCursor: string | null = null) => ({
  items,
  page: { limit: 20, nextCursor, hasMore: nextCursor !== null },
});
type Page = ReturnType<typeof pageOf>;

function mockApi(messages?: NotificationMessage[]) {
  const api = createMockNotificationsApi({
    session: SESSION,
    ...(messages && { messages: messages.map((message) => ({ tenantId: SESSION.tenantId!, message })) }),
  });
  return { api, list: jest.spyOn(api, 'listMessages'), get: jest.spyOn(api, 'getMessage') };
}

/** Tres páginas de dos filas: pintar las 20 reales es lo que más tarda. Las reales, con el cursor del mock, en el primer test de «paginación». */
function mockShortPages() {
  const mocked = mockApi();
  const all = build(6);
  mocked.list.mockImplementation(async ({ cursor } = {}) => {
    const start = Number(cursor ?? 0);
    return pageOf(all.slice(start, start + 2), start < 4 ? String(start + 2) : null);
  });
  return mocked;
}

/** Rutas reales de la app con los adaptadores de rbac y de notificaciones sustituidos. */
function renderRoute(api: NotificationsApi, path = HISTORY, options: Omit<Parameters<typeof renderAppRoutes>[0], 'initialPath'> = {}) {
  jest.spyOn(gate as { AVAILABLE_MOCK_NOTIFICATIONS_API: () => NotificationsApi }, 'AVAILABLE_MOCK_NOTIFICATIONS_API').mockReturnValue(api);
  return { ...renderAppRoutes({ session: SESSION, ...options, initialPath: path }), user: setupUser() };
}

beforeEach(() => {
  provideRbacApi((session) => createMockRbacApi({ session }));
});
afterEach(() => focusManager.setFocused(undefined));

/** Vuelve a la pestaña: TanStack Query revalida. */
function refocusWindow() {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
}

function mockBrowserTimeZone(timeZone: string) {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions;
  jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...original.call(this), timeZone };
  });
}

/** Caché que sobrevive a salir de la vista, como en la app. */
function lastingClient() {
  const client = createTestQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, gcTime: 60_000 } });
  return client;
}

const cached = (client: QueryClient) =>
  JSON.stringify(client.getQueryCache().findAll({ queryKey: ['notification-messages'] }).map((query) => query.state.data ?? null));

const main = () => within(screen.getByRole('main'));
const findTable = () => screen.findByRole('table', { name: 'Historial de mensajes' });
const rows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1);
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent);
const loadMore = () => main().getByRole('button', { name: 'Cargar más' });
const announcement = () => main().getByRole('status');
const field = (term: string) => main().getByText(term, { selector: 'dt' }).nextElementSibling;
const forbidden = () => createMockError({ status: 403, code: 'FORBIDDEN' });
const failure = (requestId: string) => createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId });

describe('lista', () => {
  it('muestra las columnas y pide la primera página sin filtros', async () => {
    const { api, list } = mockApi([MESSAGE]);
    renderRoute(api);
    const table = await findTable();
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Fecha',
      'Tipo y plantilla',
      'Canal',
      'Destinatario',
      'Estado',
    ]);
    expect(cells(rows(table)[0]!).slice(1)).toEqual([
      'InvitaciónPlantilla invitation-tpl · v3',
      'Correo electrónico',
      RECIPIENT,
      'Entregado',
    ]);
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ limit: 20 }, { signal: expect.any(AbortSignal) });
  });

  it('destinatario null y códigos desconocidos', async () => {
    const odd = { ...MESSAGE, recipient: null, eventType: 'constructor', channel: 'sms', status: 'bounced' };
    renderRoute(mockApi([odd]).api);
    expect(cells(rows(await findTable())[0]!).slice(1)).toEqual([
      'constructorPlantilla invitation-tpl · v3',
      'sms',
      'No disponible',
      'Desconocido',
    ]);
  });

  // El instante es 16 de diciembre en UTC y todavía 15 en México.
  it.each([
    ['America/Mexico_City', 'America/Mexico_City', /^15 dic 2026.*9:30:05/],
    ['UTC', 'UTC', /^16 dic 2026.*3:30:05/],
    ['Etc/GMT+6', 'UTC', /^16 dic 2026.*3:30:05/],
  ])('con el navegador en %s, fechas en %s', async (browser, applied, expected) => {
    mockBrowserTimeZone(browser);
    renderRoute(mockApi([MESSAGE]).api);
    expect(within(await findTable()).getByText(expected)).toHaveAttribute('title', `${MESSAGE.createdAt} (${applied})`);
    expect(screen.getByText(`Fechas en la zona horaria ${applied}.`)).toBeInTheDocument();
  });

  it('carga y vacío', async () => {
    const { api, list } = mockApi([]);
    let respond!: (page: Page) => void;
    list.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    renderRoute(api);
    expect(await screen.findByText('Cargando historial de mensajes…')).toBeInTheDocument();
    await settle(() => respond(pageOf([])));
    expect(await screen.findByText('No hay mensajes')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it.each([
    ['500', failure('req-lista'), 'req-lista'],
    ['401', createMockError({ status: 401, code: 'UNAUTHENTICATED', requestId: 'req-401' }), 'Tu sesión no es válida'],
  ])('%s: aviso, folio y «Reintentar» sin perder el foco', async (_label, error, text) => {
    const { api, list } = mockApi([MESSAGE]);
    list.mockRejectedValueOnce(error);
    const { user } = renderRoute(api);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert).toHaveTextContent(error.requestId);
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(rows(await findTable())).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(main().getByRole('group', { name: 'Mensajes' })).toHaveFocus();
  });

  it('una recarga fallida conserva las filas, avisa y se puede reintentar', async () => {
    const { api, list } = mockApi([MESSAGE]);
    const { user } = renderRoute(api);
    await findTable();
    list.mockRejectedValueOnce(failure('req-recarga'));
    refocusWindow();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos actualizar el historial');
    expect(screen.getByRole('table')).toBeInTheDocument();

    let respond!: (page: Page) => void;
    list.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Actualizando el historial…')).toBeInTheDocument();
    await settle(() => respond(pageOf([MESSAGE])));
    await waitFor(() => expect(screen.queryByText('Actualizando el historial…')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('filtros y URL', () => {
  it('leen la URL, la actualizan y llegan a la petición', async () => {
    const { api, list } = mockApi();
    const { user, location } = renderRoute(api, `${HISTORY}?status=failed`);
    expect(rows(await findTable())).toHaveLength(2);
    expect(main().getByLabelText('Estado')).toHaveValue('failed');
    expect(list).toHaveBeenLastCalledWith({ status: 'failed', limit: 20 }, expect.anything());

    await user.selectOptions(main().getByLabelText('Tipo de evento'), 'Recuperación de contraseña');
    expect(location.current?.search).toBe('?status=failed&eventType=password-recovery');
    await waitFor(() => expect(rows(screen.getByRole('table'))).toHaveLength(1));

    await user.selectOptions(main().getByLabelText('Canal'), 'Correo electrónico');
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        { status: 'failed', channel: 'email', eventType: 'password-recovery', limit: 20 },
        expect.anything(),
      ),
    );
  });

  it('quitar un filtro conserva los demás', async () => {
    const { user, location } = renderRoute(mockApi().api, `${HISTORY}?status=failed&channel=email&eventType=password-recovery`);
    await findTable();
    await user.selectOptions(main().getByLabelText('Estado'), 'Todos los estados');
    expect(location.current?.search).toBe('?channel=email&eventType=password-recovery');
  });

  it('«Limpiar filtros» los quita todos y lleva el foco al grupo', async () => {
    const { user, location } = renderRoute(mockApi().api, `${HISTORY}?channel=email&eventType=password-recovery`);
    await findTable();
    await user.click(main().getByRole('button', { name: 'Limpiar filtros' }));
    expect(location.current?.search).toBe('');
    expect(main().getByRole('group', { name: 'Filtros' })).toHaveFocus();
    expect(main().queryByRole('button', { name: 'Limpiar filtros' })).not.toBeInTheDocument();
    await waitFor(() => expect(rows(screen.getByRole('table'))).toHaveLength(5));
  });

  it('un valor no válido se ignora y desaparece al cambiar otro filtro', async () => {
    const { api, list } = mockApi();
    const { user, location } = renderRoute(api, `${HISTORY}?status=FAILED&channel=sms&eventType=constructor&cursor=x`);
    await findTable();
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ limit: 20 }, expect.anything());
    for (const label of ['Estado', 'Canal', 'Tipo de evento']) {
      expect(main().getByLabelText(label)).toHaveValue('');
    }
    await user.selectOptions(main().getByLabelText('Estado'), 'Enviado');
    expect(location.current?.search).toBe('?status=sent');
  });

  it('vacío con filtros', async () => {
    renderRoute(mockApi([MESSAGE]).api, `${HISTORY}?status=queued`);
    expect(await screen.findByText('Ningún mensaje coincide con los filtros')).toBeInTheDocument();
    expect(main().getByRole('button', { name: 'Limpiar filtros' })).toBeInTheDocument();
  });

  it('el detalle conserva los filtros al volver', async () => {
    const { user, location } = renderRoute(mockApi([MESSAGE]).api, `${HISTORY}?status=delivered`);
    await user.click(within(await findTable()).getByRole('link', { name: /^Invitación, ver detalle del / }));
    expect(location.current).toMatchObject({ pathname: `${HISTORY}/msg-1`, search: '?status=delivered' });
    await user.click(await main().findByRole('link', { name: 'Volver al historial' }));
    expect(location.current).toMatchObject({ pathname: HISTORY, search: '?status=delivered' });
  });
});

describe('paginación', () => {
  it('«Cargar más» usa el cursor, lleva el foco a la primera fila nueva y lo anuncia', async () => {
    const { api, list } = mockApi(build(25));
    const { user } = renderRoute(api, `${HISTORY}?status=delivered`);
    const table = await findTable();
    expect(rows(table)).toHaveLength(20);
    await user.click(loadMore());
    await waitFor(() => expect(rows(table)[20]).toHaveFocus());
    expect(announcement()).toHaveTextContent('5 mensajes nuevos. 25 en total.');
    expect(list).toHaveBeenLastCalledWith(
      { status: 'delivered', limit: 20, cursor: 'mock-notifications-cursor:20' },
      expect.anything(),
    );
    expect(main().queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
  });

  it('un mensaje repetido se pinta una vez y el foco va al contenedor', async () => {
    const { api, list } = mockApi();
    list.mockResolvedValueOnce(pageOf([MESSAGE], 'c2')).mockResolvedValueOnce(pageOf([MESSAGE]));
    const { user } = renderRoute(api);
    const table = await findTable();
    await user.click(loadMore());
    await waitFor(() => expect(announcement()).toHaveTextContent('No hay mensajes nuevos en esta página.'));
    expect(rows(table)).toHaveLength(1);
    expect(main().getByRole('group', { name: 'Mensajes' })).toHaveFocus();
  });

  it('una primera página vacía con más páginas no se presenta como el final', async () => {
    const { api, list } = mockApi();
    list.mockResolvedValueOnce(pageOf([], 'c2')).mockResolvedValueOnce(pageOf([MESSAGE]));
    const { user } = renderRoute(api);
    expect(await screen.findByText(/Carga más para seguir buscando/)).toBeInTheDocument();
    await user.click(loadMore());
    expect(rows(await findTable())).toHaveLength(1);
    expect(announcement()).toHaveTextContent('1 mensaje nuevo. 1 en total.');
  });

  it('no quita el foco a quien ya se movió', async () => {
    const { api, list } = mockApi();
    let respond!: (page: Page) => void;
    list.mockResolvedValueOnce(pageOf([MESSAGE], 'c2')).mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    const { user } = renderRoute(api);
    await findTable();
    await user.click(loadMore());
    const status = main().getByLabelText('Estado');
    act(() => status.focus());
    await settle(() => respond(pageOf([{ ...MESSAGE, id: 'msg-2' }])));
    await waitFor(() => expect(announcement()).toHaveTextContent('1 mensaje nuevo. 2 en total.'));
    expect(status).toHaveFocus();
  });

  it('si falla la página siguiente conserva las filas; dos clics en «Reintentar» lanzan una petición', async () => {
    const { api, list } = mockShortPages();
    const { user } = renderRoute(api);
    const table = await findTable();
    list.mockRejectedValueOnce(failure('req-pagina'));
    await user.click(loadMore());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos cargar más mensajes');
    expect(alert).toHaveTextContent('req-pagina');
    expect(rows(table)).toHaveLength(2);

    let respond!: (page: Page) => void;
    list.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    const button = within(alert).getByRole('button', { name: 'Reintentar' });
    // En el mismo lote: el segundo clic llega antes de que el botón desaparezca.
    act(() => {
      button.click();
      button.click();
    });
    expect(await screen.findByText('Cargando más mensajes…')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(3);
    await settle(() => respond(pageOf([{ ...MESSAGE, id: 'msg-nuevo' }])));
    await waitFor(() => expect(rows(table)).toHaveLength(3));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('el anuncio se borra al recargar', async () => {
    const { api, list } = mockShortPages();
    const { user } = renderRoute(api);
    await findTable();
    await user.click(loadMore());
    await waitFor(() => expect(announcement()).toHaveTextContent('4 en total'));
    list.mockReturnValueOnce(new Promise(() => undefined));
    refocusWindow();
    await waitFor(() => expect(announcement()).toBeEmptyDOMElement());
  });
});

describe('pérdida de acceso con mensajes cargados', () => {
  it.each([
    ['403', forbidden(), DENIED],
    ['403 con otro code', createMockError({ status: 403, code: 'BUSINESS_RULE_VIOLATION' }), DENIED],
    ['FORBIDDEN con otro status', createMockError({ status: 400, code: 'FORBIDDEN' }), DENIED],
    ['401', createMockError({ status: 401, code: 'UNAUTHENTICATED' }), 'Tu sesión no es válida'],
  ])('%s a mitad de la paginación: borra páginas y anuncio, y un 500 posterior no los devuelve', async (_label, error, text) => {
    const { api, list } = mockShortPages();
    const { user, queryClient } = renderRoute(api);
    const table = await findTable();
    await user.click(loadMore());
    await waitFor(() => expect(rows(table)).toHaveLength(4));
    expect(cached(queryClient)).toContain(RECIPIENT);

    list.mockRejectedValueOnce(error);
    await user.click(loadMore());
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(cached(queryClient)).not.toContain(RECIPIENT);

    list.mockRejectedValueOnce(failure('req-despues'));
    refocusWindow();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('req-despues'));
    expect(screen.queryByText(RECIPIENT)).not.toBeInTheDocument();

    // Solo una respuesta correcta los devuelve, sin el anuncio anterior.
    refocusWindow();
    expect(rows(await findTable())).toHaveLength(2);
    expect(screen.queryByText(/en total/)).not.toBeInTheDocument();
  });

  it('403 al recargar: borra las páginas y el anuncio', async () => {
    const { api, list } = mockShortPages();
    const { user, queryClient } = renderRoute(api);
    await findTable();
    await user.click(loadMore());
    await waitFor(() => expect(announcement()).toHaveTextContent('4 en total'));
    list.mockRejectedValueOnce(forbidden());
    refocusWindow();
    expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    expect(screen.queryByText(/en total/)).not.toBeInTheDocument();
    expect(cached(queryClient)).not.toContain(RECIPIENT);
  });

  it('borra también las listas con otros filtros y los detalles', async () => {
    const queryClient = lastingClient();
    const { api, list } = mockApi([MESSAGE]);
    const { user } = renderRoute(api, `${HISTORY}/msg-1`, { queryClient });
    await main().findByText(RECIPIENT);
    await user.click(main().getByRole('link', { name: 'Volver al historial' }));
    await findTable();
    list.mockRejectedValueOnce(forbidden());
    await user.selectOptions(main().getByLabelText('Estado'), 'Entregado');
    expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    expect(cached(queryClient)).not.toContain(RECIPIENT);

    list.mockReturnValueOnce(new Promise(() => undefined));
    await user.click(main().getByRole('button', { name: 'Limpiar filtros' }));
    expect(await screen.findByText('Cargando historial de mensajes…')).toBeInTheDocument();
    expect(screen.queryByText(RECIPIENT)).not.toBeInTheDocument();
    queryClient.clear();
  });

  it.each([
    ['la lista', HISTORY],
    ['el detalle', `${HISTORY}/msg-1`],
  ])('cancelar con revert tras el borrado no devuelve los datos de %s', async (_label, path) => {
    const { api, list, get } = mockApi([MESSAGE]);
    const { queryClient } = renderRoute(api, path);
    await main().findByText(RECIPIENT);
    // Se cancela en el instante entre el borrado de la caché y el rechazo de la petición.
    let cancelled = false;
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (!cancelled && event.type === 'updated' && event.action.type === 'setState') {
        cancelled = true;
        void queryClient.cancelQueries({ queryKey: ['notification-messages'] }, { revert: true });
      }
    });
    list.mockRejectedValueOnce(forbidden());
    get.mockRejectedValueOnce(forbidden());
    refocusWindow();
    await waitFor(() => expect(cancelled).toBe(true));
    unsubscribe();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(DENIED));
    expect(screen.queryByText(RECIPIENT)).not.toBeInTheDocument();
    expect(cached(queryClient)).not.toContain(RECIPIENT);
  });

  it.each([
    ['FORBIDDEN con 503 no se reintenta', 'FORBIDDEN', 2],
    ['control: un 503 sin FORBIDDEN sí', 'SERVICE_UNAVAILABLE', 3],
  ] as const)('%s', async (_label, code, calls) => {
    const queryClient = createTestQueryClient();
    const defaults = queryClient.getDefaultOptions();
    queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: shouldRetryQuery, retryDelay: 1 } });
    const { api, list } = mockApi([MESSAGE]);
    renderRoute(api, HISTORY, { queryClient });
    await findTable();
    list.mockRejectedValueOnce(createMockError({ status: 503, code }));
    refocusWindow();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(calls));
    await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(code === 'FORBIDDEN' ? 1 : 0));
    expect(list).toHaveBeenCalledTimes(calls);
  });
});

describe('acceso', () => {
  it.each([HISTORY, `${HISTORY}/msg-1`])('%s: sin notifications:read no pide nada', async (path) => {
    provideRbacApi((session) => ({
      ...createMockRbacApi({ session }),
      getEffectivePermissions: async () => ({ ...deriveAuthorizationContext(session!), permissions: ['notifications:retry'] }),
    }));
    const { api, list, get } = mockApi([MESSAGE]);
    renderRoute(api, path);
    expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    expect(list).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it.each([HISTORY, `${HISTORY}/msg-1`])('%s: otra identidad con permiso no ve lo que cargó la anterior', async (path) => {
    let signIn!: (session: Session) => void;
    function Controls() {
      signIn = useSession().signIn;
      return null;
    }
    const { api, list, get } = mockApi([MESSAGE]);
    // Un mismo QueryClient para las dos: el aislamiento no depende solo de `SessionScopedQueryProvider`.
    const queryClient = lastingClient();
    renderRoute(api, path, { queryClient, extra: <Controls /> });
    await main().findByText(RECIPIENT);

    list.mockReturnValue(new Promise(() => undefined));
    get.mockReturnValue(new Promise(() => undefined));
    act(() => signIn({ ...SESSION, userId: 'otro', tenantId: 'mock-other-tenant' }));
    expect(screen.queryByText(RECIPIENT)).not.toBeInTheDocument();
    expect(await screen.findByText(/^Cargando (historial de mensajes|el mensaje)…$/)).toBeInTheDocument();
    expect(screen.queryByText(RECIPIENT)).not.toBeInTheDocument();
    queryClient.clear();
  });
});

describe('detalle', () => {
  const DETAIL = `${HISTORY}/msg-1`;

  it('muestra los campos de §12.1, con las fechas en la zona de la sesión, y nada más', async () => {
    mockBrowserTimeZone('America/Mexico_City');
    const { api, get } = mockApi();
    get.mockResolvedValue({ ...MESSAGE, body: 'cuerpo-secreto', address: 'ana@example.invalid' } as NotificationMessage);
    const { container } = renderRoute(api, DETAIL);
    await main().findByText('Intentos');
    expect(main().getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Estado',
      'Tipo de evento',
      'Plantilla',
      'Canal',
      'Destinatario',
      'Intentos',
      'Creado',
      'Enviado',
      'Entregado',
    ]);
    expect(field('Estado')).toHaveTextContent('Entregado');
    expect(field('Tipo de evento')).toHaveTextContent('Invitación');
    expect(field('Plantilla')).toHaveTextContent('invitation-tpl · v3');
    expect(field('Canal')).toHaveTextContent('Correo electrónico');
    expect(field('Destinatario')).toHaveTextContent(RECIPIENT);
    expect(field('Intentos')).toHaveTextContent('2');
    expect(field('Creado')).toHaveTextContent(/^15 dic 2026.*9:30:05/);
    expect(field('Enviado')).toHaveTextContent(/^15 dic 2026.*9:31:05/);
    expect(field('Entregado')).toHaveTextContent(/^15 dic 2026.*9:32:05/);
    expect(container.innerHTML).not.toMatch(/cuerpo-secreto|example\.invalid/);
    expect(get).toHaveBeenCalledWith('msg-1', { signal: expect.any(AbortSignal) });
  });

  it('sin destinatario ni fechas de envío; el id opaco se codifica en la ruta', async () => {
    const { api, get } = mockApi([{ ...MESSAGE, id: 'a/b?c', recipient: null, sentAt: null, deliveredAt: null }]);
    const { user } = renderRoute(api);
    await user.click(within(await findTable()).getByRole('link'));
    await main().findByText('Intentos');
    expect(get).toHaveBeenCalledWith('a/b?c', expect.anything());
    expect(field('Destinatario')).toHaveTextContent('No disponible');
    expect(field('Enviado')).toHaveTextContent('Sin registro');
    expect(field('Entregado')).toHaveTextContent('Sin registro');
  });

  it.each(['no-existe', 'mock-notification-other-tenant'])('404 (%s): «No encontrado», con el mismo texto', async (id) => {
    renderRoute(mockApi().api, `${HISTORY}/${id}`);
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading')).toHaveTextContent(/^No encontrado$/);
    expect(alert).toHaveTextContent('No encontramos el mensaje que buscas.');
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    ['404', createMockError({ status: 404, code: 'NOT_FOUND' }), 'No encontrado'],
    ['403', forbidden(), DENIED],
    ['401', createMockError({ status: 401, code: 'UNAUTHENTICATED' }), 'Tu sesión no es válida'],
  ])('%s al recargar: retira el mensaje ya cargado, también tras un 500', async (_label, error, text) => {
    const { api, get } = mockApi([MESSAGE]);
    const { queryClient } = renderRoute(api, DETAIL);
    await main().findByText(RECIPIENT);
    get.mockRejectedValueOnce(error);
    refocusWindow();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(cached(queryClient)).not.toContain(RECIPIENT);
    get.mockRejectedValueOnce(failure('req-despues'));
    refocusWindow();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('req-despues'));
    expect(screen.queryByText(RECIPIENT)).not.toBeInTheDocument();
  });

  it('error al cargar: folio y «Reintentar» con el foco en el título', async () => {
    const { api, get } = mockApi([MESSAGE]);
    get.mockRejectedValueOnce(failure('req-detalle'));
    const { user } = renderRoute(api, DETAIL);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos cargar el mensaje');
    expect(alert).toHaveTextContent('req-detalle');
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await main().findByText(RECIPIENT)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Detalle del mensaje' })).toHaveFocus();
  });

  it('una recarga fallida conserva el mensaje y avisa', async () => {
    const { api, get } = mockApi([MESSAGE]);
    const { user } = renderRoute(api, DETAIL);
    await main().findByText(RECIPIENT);
    get.mockRejectedValueOnce(failure('req-recarga'));
    refocusWindow();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos actualizar el mensaje');
    expect(main().getByText(RECIPIENT)).toBeInTheDocument();
    get.mockReturnValueOnce(new Promise(() => undefined));
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Actualizando el mensaje…')).toBeInTheDocument();
    expect(main().getByText(RECIPIENT)).toBeInTheDocument();
  });
});
