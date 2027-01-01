import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { provideRbacApi, renderAppRoutes } from '@/app/__tests__/render-app-routes';
import { effectivePermissionsKey } from '@/modules/rbac';
import { createMockError, createMockRbacApi, deriveAuthorizationContext } from '@/modules/rbac/mocks';
import { installSimulatedClock, settle, setupUser } from '@/modules/rbac/__tests__/simulated-clock';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';
import { notify } from '@/shared/ui/toast';
import type { NotificationMessage, NotificationsApi } from '..';
import * as gate from '../context/mock-availability';
import { createMockNotificationsApi } from '../mocks';

installSimulatedClock();

const SESSION = MOCK_SESSIONS.tenantAdmin;
const HISTORY = '/app/notificaciones/historial';
const DETAIL = `${HISTORY}/msg-1`;
const DENIED = 'No tienes permiso para ver las notificaciones.';
const RECIPIENT = 'q***@e***.com';
const CONFLICT = 'Este mensaje ya no se puede reintentar';

const FAILED: NotificationMessage = {
  id: 'msg-1',
  channel: 'email',
  eventType: 'invitation',
  templateCode: 'invitation-tpl',
  templateVersion: 3,
  recipient: RECIPIENT,
  status: 'failed',
  retryable: true,
  attempts: 2,
  createdAt: '2026-12-16T03:30:05.000Z',
  sentAt: null,
  deliveredAt: null,
};
const QUEUED: NotificationMessage = { ...FAILED, status: 'queued', retryable: false };

function mockApi(messages?: NotificationMessage[]) {
  const api = createMockNotificationsApi({
    session: SESSION,
    ...(messages && { messages: messages.map((message) => ({ tenantId: SESSION.tenantId!, message })) }),
  });
  return {
    api,
    list: jest.spyOn(api, 'listMessages'),
    get: jest.spyOn(api, 'getMessage'),
    retry: jest.spyOn(api, 'retryMessage'),
  };
}

function renderRoute(api: NotificationsApi, path: string, options: Omit<Parameters<typeof renderAppRoutes>[0], 'initialPath'> = {}) {
  jest.spyOn(gate as { AVAILABLE_MOCK_NOTIFICATIONS_API: () => NotificationsApi }, 'AVAILABLE_MOCK_NOTIFICATIONS_API').mockReturnValue(api);
  return { ...renderAppRoutes({ session: SESSION, ...options, initialPath: path }), user: setupUser() };
}

/** Permisos efectivos de la sesión, modificables durante la prueba. */
let permissions: string[];
let getEffectivePermissions: jest.Mock;
beforeEach(() => {
  permissions = ['notifications:read', 'notifications:retry'];
  getEffectivePermissions = jest.fn();
  provideRbacApi((session) => ({
    ...createMockRbacApi({ session }),
    getEffectivePermissions: getEffectivePermissions.mockImplementation(async () => ({
      ...deriveAuthorizationContext(session!),
      permissions,
    })),
  }));
});
afterEach(() => focusManager.setFocused(undefined));

function setPermissions(client: QueryClient, next: string[]) {
  permissions = next;
  return act(() => client.invalidateQueries({ queryKey: effectivePermissionsKey }));
}

function refocusWindow() {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
}

/** Caché que sobrevive a salir de la vista, como en la app. */
function lastingClient() {
  const client = createTestQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    queries: { ...defaults.queries, gcTime: 60_000 },
    mutations: { ...defaults.mutations, gcTime: 60_000 },
  });
  return client;
}

const messageQueries = (client: QueryClient) => client.getQueryCache().findAll({ queryKey: ['notification-messages'] });
const cached = (client: QueryClient) => JSON.stringify(messageQueries(client).map((query) => query.state.data ?? null));

const main = () => within(screen.getByRole('main'));
const rows = async () => within(await screen.findByRole('table', { name: 'Historial de mensajes' })).getAllByRole('row').slice(1);
const quick = (name: string) => within(main().getByRole('group', { name: 'Filtros rápidos' })).getByRole('button', { name });
const status = () => main().getByText('Estado', { selector: 'dt' }).nextElementSibling;
const heading = () => screen.getByRole('heading', { level: 1, name: 'Detalle del mensaje' });
const retryButton = () => main().queryByRole('button', { name: 'Reintentar' });
type User = ReturnType<typeof renderRoute>['user'];

async function openDialog(user: User) {
  await user.click(await main().findByRole('button', { name: 'Reintentar' }));
  return within(await screen.findByRole('alertdialog'));
}
async function confirmRetry(user: User) {
  await user.click((await openDialog(user)).getByRole('button', { name: 'Reintentar' }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

describe('filtros rápidos', () => {
  // El primero, porque es ligero: el primer test de cada archivo paga además el arranque.
  it.each([
    ['Pendientes', 'queued'],
    ['Enviados', 'sent-delivered'],
    ['Fallidos', 'failed'],
    ['Reintentables', 'failed-retryable'],
  ])('%s: pulsarlo otra vez lo quita', async (name, value) => {
    const { user, location } = renderRoute(mockApi([FAILED]).api, `${HISTORY}?status=${value}`);
    await main().findByRole('group', { name: 'Filtros rápidos' });
    expect(quick(name)).toHaveAttribute('aria-pressed', 'true');
    await user.click(quick(name));
    expect(location.current?.search).toBe('');
    expect(quick(name)).toHaveAttribute('aria-pressed', 'false');
  });

  it.each([
    ['Pendientes', 'queued', { status: 'queued' }, ['En cola']],
    ['Enviados', 'sent-delivered', {}, ['Enviado', 'Entregado']],
    ['Fallidos', 'failed', { status: 'failed' }, ['Fallido · reintentable', 'Fallido']],
    ['Reintentables', 'failed-retryable', { status: 'failed' }, ['Fallido · reintentable']],
  ])('%s: URL, petición con parámetros de §12.2 y filas', async (name, value, params, statuses) => {
    const { api, list } = mockApi();
    const { user, location } = renderRoute(api, HISTORY);
    expect(await rows()).toHaveLength(5);
    await user.click(quick(name));
    expect(location.current?.search).toBe(`?status=${value}`);
    expect(quick(name)).toHaveAttribute('aria-pressed', 'true');
    expect(main().getByLabelText('Estado')).toHaveValue(value);
    await waitFor(async () =>
      expect((await rows()).map((row) => within(row).getAllByRole('cell').at(-1)!.textContent)).toEqual(statuses),
    );
    expect(list).toHaveBeenLastCalledWith({ ...params, limit: 20 }, expect.anything());
  });

  it('se lee de la URL y se combina con canal y tipo; otro filtro rápido lo sustituye', async () => {
    const { api, list } = mockApi();
    const { user, location } = renderRoute(api, `${HISTORY}?status=sent-delivered&channel=email&eventType=welcome`);
    expect(await rows()).toHaveLength(1);
    expect(quick('Enviados')).toHaveAttribute('aria-pressed', 'true');
    expect(list).toHaveBeenCalledWith({ channel: 'email', eventType: 'welcome', limit: 20 }, expect.anything());
    await user.click(quick('Reintentables'));
    expect(location.current?.search).toBe('?status=failed-retryable&channel=email&eventType=welcome');
    expect(quick('Enviados')).toHaveAttribute('aria-pressed', 'false');
    expect(await screen.findByText('Ningún mensaje coincide con los filtros')).toBeInTheDocument();
  });

  it('una página sin coincidencias no se presenta como el final, y el recuento es de lo que se ve', async () => {
    const { api, list } = mockApi();
    const page = (items: NotificationMessage[], nextCursor: string | null) => ({
      items,
      page: { limit: 20, nextCursor, hasMore: nextCursor !== null },
    });
    const permanent = { ...FAILED, retryable: false };
    list
      .mockResolvedValueOnce(page([{ ...permanent, id: 'a' }], 'c2'))
      .mockResolvedValueOnce(page([{ ...permanent, id: 'b' }, FAILED], null));
    const { user } = renderRoute(api, `${HISTORY}?status=failed-retryable`);
    expect(await screen.findByText(/Carga más para seguir buscando/)).toBeInTheDocument();
    await user.click(main().getByRole('button', { name: 'Cargar más' }));
    const [row, ...rest] = await rows();
    expect(rest).toHaveLength(0);
    await waitFor(() => expect(row).toHaveFocus());
    expect(main().getByRole('status')).toHaveTextContent('1 mensaje nuevo. 1 en total.');
  });
});

describe('cuándo existe «Reintentar»', () => {
  it.each([
    ['queued', false, 'En cola'],
    ['sent', false, 'Enviado'],
    ['sent', true, 'Enviado'],
    ['delivered', false, 'Entregado'],
    ['failed', false, 'Fallido'],
    ['failed', true, 'Fallido · reintentable'],
  ])('detalle con %s (retryable: %s): «%s», y la acción solo con failed y reintentable', async (value, retryable, label) => {
    renderRoute(mockApi([{ ...FAILED, status: value, retryable }]).api, DETAIL);
    await main().findByText(RECIPIENT);
    expect(status()?.textContent).toBe(label);
    expect(screen.queryAllByRole('button', { name: 'Reintentar' })).toHaveLength(value === 'failed' && retryable ? 1 : 0);
  });

  it('sin notifications:retry: ausente', async () => {
    permissions = ['notifications:read'];
    renderRoute(mockApi([FAILED]).api, DETAIL);
    await main().findByText(RECIPIENT);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('al perder notifications:retry con el diálogo abierto se cierra, y no se reabre al recuperarlo', async () => {
    const { api, retry } = mockApi([FAILED]);
    const { user, queryClient } = renderRoute(api, DETAIL);
    await openDialog(user);
    await setPermissions(queryClient, ['notifications:read']);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await main().findByText(RECIPIENT);
    expect(retryButton()).not.toBeInTheDocument();
    await setPermissions(queryClient, ['notifications:read', 'notifications:retry']);
    await waitFor(() => expect(retryButton()).toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(retry).not.toHaveBeenCalled();
  });

  it('si una recarga trae otro estado con el diálogo abierto, se cierra', async () => {
    const { api, get } = mockApi([FAILED]);
    const { user } = renderRoute(api, DETAIL);
    await openDialog(user);
    get.mockResolvedValue(QUEUED);
    refocusWindow();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(status()).toHaveTextContent('En cola');
  });
});

describe('reintentar', () => {
  it('cancelar no envía nada y devuelve el foco al botón', async () => {
    const { api, retry } = mockApi([FAILED]);
    const { user } = renderRoute(api, DETAIL);
    await user.click((await openDialog(user)).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(retryButton()).toHaveFocus());
    expect(retry).not.toHaveBeenCalled();
  });

  it('202: el detalle pasa a «En cola» sin volver a pedirlo, invalida las listas y la acción desaparece', async () => {
    const success = jest.spyOn(notify, 'success');
    const { api, get, retry } = mockApi([FAILED]);
    const queryClient = lastingClient();
    const { user } = renderRoute(api, `${HISTORY}?status=failed`, { queryClient });
    await user.click(within((await rows())[0]!).getByRole('link'));
    await confirmRetry(user);
    await waitFor(() => expect(status()).toHaveTextContent('En cola'));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledWith('msg-1');
    expect(get).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryCache().find({ queryKey: ['notification-messages', 'list'], exact: false })?.state.isInvalidated).toBe(true);
    await waitFor(() => expect(heading()).toHaveFocus());
    expect(retryButton()).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(success).toHaveBeenCalledTimes(1);
    queryClient.clear();
  });

  it('una recarga anterior al reintento no devuelve el estado viejo', async () => {
    const { api, get } = mockApi([FAILED]);
    const { user } = renderRoute(api, DETAIL);
    await main().findByText(RECIPIENT);
    const stale = deferred<NotificationMessage>();
    get.mockReturnValueOnce(stale.promise);
    refocusWindow();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await confirmRetry(user);
    await waitFor(() => expect(status()).toHaveTextContent('En cola'));
    await settle(() => stale.resolve(FAILED), 20);
    expect(status()).toHaveTextContent('En cola');
  });

  it('doble clic: una sola petición, con los botones deshabilitados mientras está en curso', async () => {
    const success = jest.spyOn(notify, 'success');
    const { api, retry } = mockApi([FAILED]);
    const pending = deferred<NotificationMessage>();
    retry.mockReturnValueOnce(pending.promise);
    const { user } = renderRoute(api, DETAIL);
    const button = (await openDialog(user)).getByRole('button', { name: 'Reintentar' });
    // En el mismo lote: el segundo clic llega antes de que React deshabilite el botón.
    await settle(() => {
      button.click();
      button.click();
    });
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Reintentar', hidden: true })).toBeDisabled();
    await settle(() => pending.resolve(QUEUED));
    await waitFor(() => expect(status()).toHaveTextContent('En cola'));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalledTimes(1);
  });

  it('sigue deshabilitado al salir del detalle y volver con la petición en curso', async () => {
    const { api, retry } = mockApi([FAILED]);
    const pending = deferred<NotificationMessage>();
    retry.mockReturnValueOnce(pending.promise);
    const queryClient = lastingClient();
    const { user } = renderRoute(api, DETAIL, { queryClient });
    await confirmRetry(user);
    fireEvent.click(screen.getByRole('link', { name: 'Volver al historial', hidden: true }));
    fireEvent.click(within((await rows())[0]!).getByRole('link', { hidden: true }));
    await main().findByText('Intentos');
    expect(retryButton()).toBeDisabled();
    await settle(() => pending.resolve(QUEUED));
    await waitFor(() => expect(status()).toHaveTextContent('En cola'));
    queryClient.clear();
  });

  it('409: avisa con folio y recarga el detalle', async () => {
    const { api, get, retry } = mockApi([FAILED]);
    const { user } = renderRoute(api, DETAIL);
    await main().findByText(RECIPIENT);
    get.mockResolvedValue({ ...FAILED, status: 'delivered', retryable: false });
    retry.mockRejectedValueOnce(createMockError({ status: 409, code: 'CONFLICT', requestId: 'req-409' }));
    await confirmRetry(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(CONFLICT);
    expect(alert).toHaveTextContent('req-409');
    await waitFor(() => expect(status()).toHaveTextContent('Entregado'));
    expect(get).toHaveBeenCalledTimes(2);
    expect(retryButton()).not.toBeInTheDocument();
    expect(heading()).toHaveFocus();
  });

  it.each([
    ['404', createMockError({ status: 404, code: 'NOT_FOUND', requestId: 'req-x' }), 'No encontrado'],
    ['401', createMockError({ status: 401, code: 'UNAUTHENTICATED', requestId: 'req-x' }), 'Tu sesión no es válida'],
  ])('%s: el mismo estado que el detalle, sin dejar el mensaje en la caché', async (_label, error, text) => {
    const { api, get, retry } = mockApi([FAILED]);
    const { user, queryClient } = renderRoute(api, DETAIL);
    retry.mockRejectedValueOnce(error);
    await confirmRetry(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert).toHaveTextContent('req-x');
    expect(screen.queryByText(RECIPIENT)).not.toBeInTheDocument();
    expect(cached(queryClient)).not.toContain(RECIPIENT);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('403 con los permisos sin cambios: los vuelve a pedir y la acción no reaparece', async () => {
    const { api, retry } = mockApi([FAILED]);
    const { user } = renderRoute(api, DETAIL);
    await main().findByText(RECIPIENT);
    expect(getEffectivePermissions).toHaveBeenCalledTimes(1);
    const reloaded = deferred<void>();
    const respond = getEffectivePermissions.getMockImplementation()!;
    getEffectivePermissions.mockImplementationOnce(() => reloaded.promise.then(respond));
    retry.mockRejectedValueOnce(createMockError({ status: 403, code: 'FORBIDDEN' }));
    await confirmRetry(user);
    await waitFor(() => expect(getEffectivePermissions).toHaveBeenCalledTimes(2));
    await settle(() => reloaded.resolve());
    expect(await main().findByText(RECIPIENT)).toBeInTheDocument();
    expect(permissions).toContain('notifications:retry');
    expect(screen.getByText('No tienes permiso para reintentar este mensaje.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('403 porque perdió notifications:retry: sin permiso, sin acción y con el mensaje visible', async () => {
    const { api, retry } = mockApi([FAILED]);
    const { user } = renderRoute(api, DETAIL);
    retry.mockImplementationOnce(async () => {
      permissions = ['notifications:read'];
      throw createMockError({ status: 403, code: 'FORBIDDEN' });
    });
    await confirmRetry(user);
    expect(await screen.findByText('No tienes permiso para reintentar este mensaje.')).toBeInTheDocument();
    expect(await main().findByText(RECIPIENT)).toBeInTheDocument();
    expect(retryButton()).not.toBeInTheDocument();
  });

  it('otro error: folio, la acción sigue y un nuevo intento quita el aviso', async () => {
    const { api, get, retry } = mockApi([FAILED]);
    const { user } = renderRoute(api, DETAIL);
    retry.mockRejectedValueOnce(createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-500' }));
    await confirmRetry(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos reintentar el mensaje');
    expect(alert).toHaveTextContent('req-500');
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await confirmRetry(user);
    await waitFor(() => expect(status()).toHaveTextContent('En cola'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('el fallo sale una sola vez: en la vista y en ningún toast', async () => {
    const toast = jest.spyOn(notify, 'error');
    const globalToast = jest.fn();
    const { api, retry } = mockApi([FAILED]);
    const { user } = renderRoute(api, DETAIL, { queryClient: createTestQueryClient({ notifyError: globalToast }) });
    retry.mockRejectedValueOnce(createMockError({ status: 500, code: 'INTERNAL_ERROR' }));
    await confirmRetry(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos reintentar el mensaje');
    expect(globalToast).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe('limpieza de la caché', () => {
  it('al salir del detalle, la respuesta del reintento no se queda en la caché de mutaciones', async () => {
    const queryClient = lastingClient();
    const { user } = renderRoute(mockApi([FAILED]).api, DETAIL, { queryClient });
    await confirmRetry(user);
    await waitFor(() => expect(status()).toHaveTextContent('En cola'));
    await waitFor(() => expect(heading()).toHaveFocus());
    await user.click(screen.getByRole('link', { name: 'Volver al historial' }));
    await rows();
    await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(0));
    queryClient.clear();
  });

  it('al perder notifications:read elimina listas y detalles, y un reintento en curso no los devuelve', async () => {
    const { api, retry } = mockApi([FAILED]);
    const pending = deferred<NotificationMessage>();
    retry.mockReturnValueOnce(pending.promise);
    const queryClient = lastingClient();
    const { user } = renderRoute(api, HISTORY, { queryClient });
    await user.click(within((await rows())[0]!).getByRole('link'));
    await confirmRetry(user);
    expect(messageQueries(queryClient)).toHaveLength(2);

    await setPermissions(queryClient, ['notifications:retry']);
    expect(await screen.findByText(DENIED)).toBeInTheDocument();
    expect(messageQueries(queryClient)).toHaveLength(0);
    await settle(() => pending.resolve(QUEUED));
    expect(messageQueries(queryClient)).toHaveLength(0);
    queryClient.clear();
  });

  it('volver a pedir los permisos sin perderlos conserva los mensajes', async () => {
    const queryClient = lastingClient();
    renderRoute(mockApi([FAILED]).api, HISTORY, { queryClient });
    await rows();
    await setPermissions(queryClient, permissions);
    await rows();
    expect(cached(queryClient)).toContain(RECIPIENT);
    queryClient.clear();
  });

  it('al cambiar de identidad elimina los mensajes de la anterior, aunque compartan QueryClient', async () => {
    let signIn!: (session: Session) => void;
    function Controls() {
      signIn = useSession().signIn;
      return null;
    }
    const queryClient = lastingClient();
    const { api, list } = mockApi([FAILED]);
    renderRoute(api, HISTORY, { queryClient, extra: <Controls /> });
    await rows();
    list.mockReturnValue(new Promise(() => undefined));
    act(() => signIn({ ...SESSION, userId: 'otro' }));
    await waitFor(() => expect(cached(queryClient)).not.toContain(RECIPIENT));
    queryClient.clear();
  });
});
