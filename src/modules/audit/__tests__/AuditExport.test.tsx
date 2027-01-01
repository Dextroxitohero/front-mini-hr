import { onlineManager } from '@tanstack/react-query';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { provideRbacApi, type RenderAppRoutesOptions } from '@/app/__tests__/render-app-routes';
import { createMockError, createMockRbacApi, deriveAuthorizationContext } from '@/modules/rbac/mocks';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';
import { notify } from '@/shared/ui/toast';
import { useNavigate } from 'react-router';
import type { AuditApi } from '..';
import { auditDetailKey } from '../api/query-keys';
import {
  ACTOR,
  EVENT,
  LOG,
  SESSION,
  build,
  cached,
  failure,
  findTable,
  forbidden,
  lastingClient,
  loadMore,
  main,
  pageOf,
  mockApi,
  mockBrowserTimeZone,
  renderAudit,
  rows,
  unauthenticated,
  unavailable,
} from './helpers';

// Como `FAST` en `helpers.tsx`: con el equipo cargado estos tests superaban los 5 s.
// El diálogo y el error se comprueban en «son accesibles»;
// «Exportar CSV», en `AuditLog.test.tsx`.
configure({ defaultHidden: true });

const CSV = 'occurredAt,actorType\r\n2026-12-15T00:00:00.000Z,user\r\n';
const BLOB_URL = 'blob:http://localhost/auditoria';
const PLATFORM = MOCK_SESSIONS.superadmin;
const { createObjectURL, revokeObjectURL } = URL;

let downloads: { href: string; name: string; attached: boolean; revoked: number }[];
const createUrl = jest.fn<string, [Blob]>();
const revokeUrl = jest.fn<void, [string]>();

beforeEach(() => {
  downloads = [];
  createUrl.mockReturnValue(BLOB_URL);
  Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ href: this.href, name: this.download, attached: this.isConnected, revoked: revokeUrl.mock.calls.length });
  });
  jest.spyOn(window, 'open').mockReturnValue(null);
});
afterEach(() => {
  expect(window.open).not.toHaveBeenCalled();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  jest.useRealTimers();
});

const permissionsOf = (session: Session, permissions: string[]) => ({ ...deriveAuthorizationContext(session), permissions });

function grant(...permissions: string[]) {
  const effective = jest.fn(async (session: Session) => permissionsOf(session, permissions));
  provideRbacApi((session) => ({ ...createMockRbacApi({ session }), getEffectivePermissions: () => effective(session!) }));
  return effective;
}

function setup(path = LOG, options: RenderAppRoutesOptions = {}) {
  const { api } = mockApi([EVENT], options.session ?? SESSION);
  const exportEvents = jest.spyOn(api, 'exportEvents').mockResolvedValue(CSV);
  return { api, exportEvents, ...renderAudit(api, path, options) };
}

function read<T>(start: (reader: FileReader) => void) {
  return new Promise<T>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as T);
    start(reader);
  });
}
const readBlob = (blob: Blob) => read<string>((reader) => reader.readAsText(blob));
/** Los bytes: `readAsText` se salta el BOM. */
const readBytes = async (blob: Blob) => [...new Uint8Array(await read<ArrayBuffer>((reader) => reader.readAsArrayBuffer(blob)))];

const exportButton = () => main().getByRole('button', { name: 'Exportar CSV' });
const dialog = () => screen.findByRole('alertdialog', { name: '¿Exportar la auditoría?' });
type User = ReturnType<typeof renderAudit>['user'];
async function openDialog(user: User) {
  await user.click(await main().findByRole('button', { name: 'Exportar CSV' }));
  return dialog();
}
async function confirmExport(user: User) {
  const opened = await openDialog(user);
  await user.click(within(opened).getByRole('button', { name: 'Exportar' }));
}

function deferred() {
  let resolve!: (csv: string) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<string>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('permiso', () => {
  it.each([
    ['tenant', LOG, SESSION, ['audit:read', 'audit:export']],
    ['plataforma', '/admin/auditoria', PLATFORM, ['platform-audit:read', 'platform-audit:export']],
  ] as const)('%s: con su permiso de exportación exporta', async (_scope, path, session, permissions) => {
    grant(...permissions);
    const { user, exportEvents } = setup(path, { session });
    await main().findByRole('button', { name: 'Exportar CSV' });
    await user.click(exportButton());
    await user.click(within(await dialog()).getByRole('button', { name: 'Exportar' }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(exportEvents).toHaveBeenCalledWith({}, expect.anything());
  });

  it.each([
    ['tenant, solo con la lectura', LOG, SESSION, ['audit:read']],
    ['tenant, con la exportación de plataforma', LOG, SESSION, ['audit:read', 'platform-audit:export']],
    ['plataforma, solo con la lectura', '/admin/auditoria', PLATFORM, ['platform-audit:read']],
    ['plataforma, con la exportación de tenant', '/admin/auditoria', PLATFORM, ['platform-audit:read', 'audit:export']],
  ] as const)('%s: no hay botón', async (_label, path, session, permissions) => {
    grant(...permissions);
    setup(path, { session });
    await main().findByRole('group', { name: 'Eventos' });
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument();
  });

  it.each([
    ['administrador de tenant', LOG, SESSION],
    ['SuperAdmin', '/admin/auditoria', PLATFORM],
  ] as const)('con los permisos del rol mock de %s, el botón aparece', async (_label, path, session) => {
    setup(path, { session });
    expect(await main().findByRole('button', { name: 'Exportar CSV' })).toBeInTheDocument();
  });

  it('sin la lectura, o con los permisos pendientes, tampoco', async () => {
    grant('audit:export').mockReturnValueOnce(new Promise(() => undefined));
    const { unmount } = setup();
    expect(await screen.findByText('Cargando permisos…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument();
    unmount();
    setup();
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para ver la auditoría.');
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument();
  });
});

describe('con permiso', () => {
  beforeEach(() => void grant('audit:read', 'audit:export'));

  it.each([
    ['', 'No hay filtros aplicados. Periodo: últimos 30 días.'],
    ['?action=role.create', 'Se aplica 1 filtro. Periodo: últimos 30 días.'],
    ['?outcome=denied&from=2026-12-01&to=2026-12-10', 'Se aplican 3 filtros. Periodo: del 1 dic 2026 al 10 dic 2026.'],
    // Un valor no válido de la dirección se ignora: no cuenta.
    ['?outcome=denied&action=inventada', 'Se aplica 1 filtro. Periodo: últimos 30 días.'],
  ])('%s: la confirmación avisa del registro y de los filtros, y cancelar no pide nada', async (search, text) => {
    const { user, exportEvents } = setup(`${LOG}${search}`);
    const opened = await openDialog(user);
    expect(opened).toHaveAccessibleDescription(`Esta exportación quedará registrada en la auditoría. ${text}`);
    expect(opened).toContainElement(document.activeElement as HTMLElement);
    await user.click(within(opened).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(exportButton()).toHaveFocus());
    expect(exportEvents).not.toHaveBeenCalled();
  });

  it('usa los filtros aplicados, no los que se están editando', async () => {
    mockBrowserTimeZone('America/Mexico_City');
    const { user, exportEvents } = setup(`${LOG}?actorId=${ACTOR}&outcome=succeeded&from=2026-12-01&to=2026-12-10`);
    await main().findByRole('button', { name: 'Exportar CSV' });
    // Sin teclear: cada pulsación vuelve a pintar la página.
    fireEvent.change(main().getByLabelText('Actor (id)'), { target: { value: 'otro-actor' } });
    fireEvent.change(main().getByLabelText('Resultado'), { target: { value: 'denied' } });
    await user.click(exportButton());
    expect(await dialog()).toHaveAccessibleDescription(/Se aplican 4 filtros/);
    await user.click(screen.getByRole('button', { name: 'Exportar' }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(exportEvents.mock.calls.map(([filters]) => filters)).toEqual([
      { actorId: ACTOR, outcome: 'succeeded', from: '2026-12-01T06:00:00.000Z', to: '2026-12-11T06:00:00.000Z' },
    ]);
  });

  it.each([
    ['America/Mexico_City', 'auditoria-2026-12-15.csv'],
    ['Asia/Tokyo', 'auditoria-2026-12-16.csv'],
  ])('descarga un Blob text/csv con la fecha en %s, y después revoca la URL', async (timeZone, name) => {
    // Antes que el reloj, como en `AuditToday.test.tsx`.
    mockBrowserTimeZone(timeZone);
    jest.useFakeTimers({ now: new Date('2026-12-16T05:00:00.000Z'), advanceTimers: true });
    const success = jest.spyOn(notify, 'success');
    const { user, queryClient } = setup();
    await confirmExport(user);
    await waitFor(() => expect(revokeUrl).toHaveBeenCalledTimes(1));
    expect(revokeUrl).toHaveBeenCalledWith(BLOB_URL);
    expect(downloads).toEqual([{ href: BLOB_URL, name, attached: true, revoked: 0 }]);
    const blob = createUrl.mock.calls[0]![0];
    expect(blob.type).toBe('text/csv;charset=utf-8');
    await expect(readBlob(blob)).resolves.toBe(CSV);
    expect(success).toHaveBeenCalledWith('Auditoría exportada', `Se descargó ${name}.`);
    await waitFor(() => expect(exportButton()).toHaveFocus());
    expect(document.querySelector('a[download]')).toBeNull();
    // El contenido no queda en memoria.
    expect(JSON.stringify(queryClient.getMutationCache().getAll().map(({ state }) => state.data ?? null))).not.toContain('occurredAt');
    expect(cached(queryClient)).not.toContain('occurredAt,');
  });

  it('un solo envío en curso: el doble clic no duplica y el diálogo no se cierra hasta terminar', async () => {
    const { user, exportEvents } = setup();
    const { promise, resolve } = deferred();
    exportEvents.mockReturnValue(promise);
    const opened = await openDialog(user);
    const confirm = within(opened).getByRole('button', { name: 'Exportar' });
    // En el mismo tick: el segundo llega antes de que el botón se deshabilite.
    act(() => {
      confirm.click();
      confirm.click();
    });
    fireEvent.click(confirm);
    expect(confirm).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(opened).toBeInTheDocument();
    await act(async () => resolve(CSV));
    await waitFor(() => expect(opened).not.toBeInTheDocument());
    expect(exportEvents).toHaveBeenCalledTimes(1);
    expect(downloads).toHaveLength(1);
  });

  it('al terminar se puede volver a exportar', async () => {
    const { user } = setup();
    await confirmExport(user);
    await waitFor(() => expect(downloads).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await confirmExport(user);
    await waitFor(() => expect(downloads).toHaveLength(2));
  });

  const tooLarge = (details?: Parameters<typeof createMockError>[0]['details']) =>
    createMockError({ status: 422, code: 'AUDIT_EXPORT_TOO_LARGE', requestId: 'req-422', details });
  it.each([
    ['422 con límite', tooLarge([{ field: 'query', issue: 'too_long', limit: 10_000 }]), /Supera el máximo de 10,000 eventos por archivo\. Acota los filtros.*req-422/],
    ['422 sin límite', tooLarge(), /Supera el máximo de eventos por archivo\. Acota los filtros/],
    ['422 con un límite no válido', tooLarge([{ limit: '<b>' }]), /Supera el máximo de eventos por archivo/],
    ['403', createMockError({ status: 403, code: 'FORBIDDEN' }), /No tienes permiso para exportar la auditoría/],
    ['503', unavailable(), /Servicio de auditoría no disponible.*req-503/],
    ['500', failure('req-500'), /No pudimos exportar la auditoría.*req-500/],
    ['red', createMockError({ status: 0, code: 'NETWORK_ERROR', message: 'No pudimos conectar con el servidor.' }), /No pudimos conectar con el servidor/],
  ])('%s: se muestra con el foco en el mensaje, sin toast, sin descarga y sin reintento; la lista sigue', async (_label, error, text) => {
    const notifyError = jest.fn();
    const { api, user, exportEvents } = setup(LOG, { queryClient: createTestQueryClient({ notifyError }) });
    await findTable();
    exportEvents.mockRejectedValueOnce(error);
    await confirmExport(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    await waitFor(() => expect(main().getByRole('group', { name: 'Error de la exportación' })).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(exportEvents).toHaveBeenCalledTimes(1);
    expect(notifyError).not.toHaveBeenCalled();
    expect(createUrl).not.toHaveBeenCalled();
    expect(await findTable()).toHaveTextContent(ACTOR);
    // Un fallo no deja evento en la bitácora: no hay nada que recargar.
    expect(api.listEvents).toHaveBeenCalledTimes(1);
  });

  it('volver a exportar quita el error', async () => {
    const { user, exportEvents } = setup();
    exportEvents.mockRejectedValueOnce(failure('req-500'));
    await confirmExport(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('req-500');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

    await confirmExport(user);
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('el diálogo, sus botones y el error son accesibles', async () => {
    // `hidden: false` no encuentra nada dentro de un `aria-hidden`.
    const STRICT = { hidden: false } as const;
    const { user, exportEvents } = setup();
    exportEvents.mockRejectedValueOnce(failure('req-500'));
    await openDialog(user);
    const opened = within(screen.getByRole('alertdialog', STRICT));
    expect(opened.getByRole('button', { name: 'Cancelar', ...STRICT })).toBeEnabled();
    await user.click(opened.getByRole('button', { name: 'Exportar', ...STRICT }));
    const error = await screen.findByRole('group', { name: 'Error de la exportación', ...STRICT });
    expect(within(error).getByRole('alert', STRICT)).toHaveTextContent('req-500');
  });

  it('el error deja de mostrarse al cambiar los filtros', async () => {
    const { user, exportEvents } = setup();
    exportEvents.mockRejectedValueOnce(tooLarge());
    await confirmExport(user);
    await screen.findByRole('alert');
    await user.selectOptions(main().getByLabelText('Resultado'), 'Realizado');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.click(main().getByRole('button', { name: 'Aplicar filtros' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

const BOM_BYTES = [0xef, 0xbb, 0xbf];
it.each([
  ['sin BOM', 'acción\r\n'],
  ['con BOM', '\uFEFFacción\r\n'],
])('una respuesta %s: el archivo empieza por un solo BOM UTF-8', async (_label, csv) => {
  grant('audit:read', 'audit:export');
  const { user, exportEvents } = setup();
  exportEvents.mockResolvedValue(csv);
  await confirmExport(user);
  await waitFor(() => expect(createUrl).toHaveBeenCalled());
  const text = [...new TextEncoder().encode('acción\r\n')];
  await expect(readBytes(createUrl.mock.calls[0]![0])).resolves.toEqual([...BOM_BYTES, ...text]);
});

describe('401 al exportar', () => {
  const exportError = () => screen.findByRole('group', { name: 'Error de la exportación' });
  beforeEach(() => void grant('audit:read', 'audit:export'));

  it('borra la lista y todos los eventos en caché, con el foco en el mensaje', async () => {
    const queryClient = lastingClient();
    const { user, exportEvents } = setup(LOG, { queryClient });
    await findTable();
    // Un detalle visto antes: está en caché, pero no en pantalla.
    const identity = String(queryClient.getQueryCache().findAll({ queryKey: ['audit-log'] })[0]!.queryKey.at(-1));
    queryClient.setQueryData(auditDetailKey('evt-1', identity), EVENT);
    expect(cached(queryClient).split(ACTOR)).toHaveLength(3);

    exportEvents.mockRejectedValueOnce(unauthenticated());
    await confirmExport(user);
    const message = await exportError();
    expect(message).toHaveTextContent(/Tu sesión no es válida.*req-401/);
    await waitFor(() => expect(message).toHaveFocus());
    expect(screen.queryByText(ACTOR)).not.toBeInTheDocument();
    expect(cached(queryClient)).not.toContain(ACTOR);
    expect(createUrl).not.toHaveBeenCalled();
    queryClient.clear();
  });

  it('la lista queda en su estado de sesión no válida, y «Reintentar» la vuelve a pedir', async () => {
    const { user, exportEvents } = setup();
    exportEvents.mockRejectedValueOnce(unauthenticated());
    await confirmExport(user);
    await exportError();
    const title = await screen.findByText('No pudimos cargar la auditoría');
    expect(title.closest('[role="alert"]')).toHaveTextContent('Tu sesión no es válida');
    await user.click(screen.getByText('Reintentar'));
    expect(await findTable()).toHaveTextContent(ACTOR);
  });

  it('una página que estaba en camino no devuelve los eventos', async () => {
    const { api, user, exportEvents, queryClient } = setup();
    const list = jest.mocked(api.listEvents);
    list.mockResolvedValueOnce(pageOf(build(20), 'c1'));
    await act(() => queryClient.invalidateQueries({ queryKey: ['audit-log'] }));
    expect(rows(await findTable())).toHaveLength(20);
    let deliver!: () => void;
    list.mockReturnValueOnce(new Promise((resolve) => (deliver = () => resolve(pageOf(build(20))))));
    await user.click(loadMore());
    exportEvents.mockRejectedValueOnce(unauthenticated());
    await confirmExport(user);
    await exportError();
    await act(async () => deliver());
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(cached(queryClient)).not.toContain(ACTOR);
  });
});

it('un 403 vuelve a pedir los permisos: el botón desaparece, y el mensaje y la lista se quedan', async () => {
  const effective = grant('audit:read', 'audit:export');
  const { user, exportEvents } = setup();
  await main().findByRole('button', { name: 'Exportar CSV' });
  effective.mockImplementation(async (session) => permissionsOf(session, ['audit:read']));
  const calls = effective.mock.calls.length;
  exportEvents.mockRejectedValueOnce(forbidden());
  await confirmExport(user);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument());
  expect(effective).toHaveBeenCalledTimes(calls + 1);
  const message = main().getByRole('group', { name: 'Error de la exportación' });
  expect(message).toHaveTextContent('No tienes permiso para exportar la auditoría.');
  await waitFor(() => expect(message).toHaveFocus());
  expect(await findTable()).toHaveTextContent(ACTOR);
});

describe('sin conexión', () => {
  afterEach(() => act(() => onlineManager.setOnline(true)));

  it('falla en el acto con un mensaje de red, el diálogo se cierra y no se envía al volver la conexión', async () => {
    grant('audit:read', 'audit:export');
    const { user, exportEvents } = setup();
    exportEvents.mockRejectedValue(
      createMockError({ status: 0, code: 'NETWORK_ERROR', message: 'No pudimos conectar con el servidor.' }),
    );
    await openDialog(user);
    act(() => onlineManager.setOnline(false));
    await user.click(screen.getByRole('button', { name: 'Exportar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos conectar con el servidor.');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await act(async () => onlineManager.setOnline(true));
    expect(exportEvents).toHaveBeenCalledTimes(1);
  });
});

it('el error de un envío se ve aunque los filtros cambien mientras está en curso, y se quita con el cambio siguiente', async () => {
  grant('audit:read', 'audit:export');
  let navigate!: ReturnType<typeof useNavigate>;
  function Navigation() {
    navigate = useNavigate();
    return null;
  }
  const { user, exportEvents, location } = setup(LOG, { extra: <Navigation /> });
  const { promise, reject } = deferred();
  exportEvents.mockReturnValue(promise);
  await confirmExport(user);
  await act(async () => void navigate(`${LOG}?outcome=denied`));
  expect(location.current?.search).toBe('?outcome=denied');
  await act(async () => reject(failure('req-500')));
  const message = await screen.findByRole('group', { name: 'Error de la exportación' });
  expect(message).toHaveTextContent(/No pudimos exportar la auditoría.*req-500/);
  await waitFor(() => expect(message).toHaveFocus());
  await act(async () => void navigate(LOG));
  expect(message).not.toBeInTheDocument();
});

describe('exportación en curso', () => {
  it.each([
    ['perder el permiso', 'responde'],
    ['perder el permiso', 'falla'],
    ['cambiar de sesión', 'responde'],
  ])('%s la cancela y, si el adaptador %s igualmente, no descarga ni muestra nada', async (cause, outcome) => {
    const effective = grant('audit:read', 'audit:export');
    let signIn!: (session: Session) => void;
    function Controls() {
      signIn = useSession().signIn;
      return null;
    }
    const { user, exportEvents, queryClient } = setup(LOG, { extra: <Controls /> });
    const { promise, resolve, reject } = deferred();
    exportEvents.mockReturnValue(promise);
    await confirmExport(user);
    const signal = exportEvents.mock.calls[0]![1]!.signal!;
    expect(signal.aborted).toBe(false);

    effective.mockImplementation(async (session) => permissionsOf(session, ['audit:read']));
    if (cause === 'cambiar de sesión') {
      act(() => signIn({ ...SESSION, userId: 'otro', tenantId: 'mock-other-tenant' }));
    } else {
      await act(() => queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'audit-log' }));
    }
    await waitFor(() => expect(signal.aborted).toBe(true));
    await act(async () => (outcome === 'falla' ? reject(unauthenticated()) : resolve(CSV)));
    expect(screen.queryByRole('group', { name: 'Error de la exportación' })).not.toBeInTheDocument();
    if (cause === 'perder el permiso') {
      // Un 401 que llega tarde tampoco borra la lista.
      expect(await findTable()).toHaveTextContent(ACTOR);
    }
    expect(createUrl).not.toHaveBeenCalled();
    expect(downloads).toHaveLength(0);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});

it('con el adaptador mock descarga un CSV con los eventos de la lista, y la exportación aparece en la bitácora', async () => {
  grant('audit:read', 'audit:export');
  const { api } = mockApi([EVENT]);
  const { user } = renderAudit(api as AuditApi);
  await confirmExport(user);
  await waitFor(() => expect(createUrl).toHaveBeenCalled());
  await expect(readBlob(createUrl.mock.calls[0]![0])).resolves.toContain(`,user,${ACTOR},role.permissions.update,role,role-1,`);
  // Sin recargar la página: la lista se vuelve a pedir al terminar.
  expect(await within(await findTable()).findByText('Exportación de auditoría')).toBeInTheDocument();
  const { items } = await api.listEvents({ action: 'audit-export.create' });
  expect(items).toHaveLength(1);
});

describe('la lista al terminar la exportación', () => {
  const EXPORTED = 'Exportación de auditoría';

  /** El adaptador mock (la exportación deja su evento), con 25 eventos y la petición siguiente de la lista en manos del test. */
  async function setupPending(start: (view: ReturnType<typeof renderAudit>) => Promise<unknown>) {
    grant('audit:read', 'audit:export');
    const { api, list } = mockApi(build(25));
    const view = renderAudit(api);
    expect(rows(await findTable())).toHaveLength(20);
    let deliver!: (page: ReturnType<typeof pageOf>) => void;
    let fail!: (error: unknown) => void;
    list.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        deliver = resolve;
        fail = reject;
      }),
    );
    await start(view);
    expect(list).toHaveBeenCalledTimes(2);
    const { signal } = list.mock.calls[1]![1]!;
    await confirmExport(view.user);
    await waitFor(() => expect(downloads).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    return { list, signal: signal!, deliver, fail };
  }

  it('no cancela un «Cargar más» en curso: espera a esa página y después recarga', async () => {
    const { list, signal, deliver } = await setupPending(({ user }) => user.click(loadMore()));
    expect(signal.aborted).toBe(false);
    expect(list).toHaveBeenCalledTimes(2);

    await act(async () => deliver(pageOf(build(25).slice(20))));
    expect(await within(await findTable()).findByText(EXPORTED)).toBeInTheDocument();
    // Las dos páginas, más el evento de la exportación.
    await waitFor(async () => expect(rows(await findTable())).toHaveLength(26));
    expect(signal.aborted).toBe(false);
    expect(list).toHaveBeenCalledTimes(4);
  });

  it('si esa página falla, también recarga', async () => {
    const { list, fail } = await setupPending(({ user }) => user.click(loadMore()));
    expect(list).toHaveBeenCalledTimes(2);
    await act(async () => fail(failure('req-pagina')));
    expect(await within(await findTable()).findByText(EXPORTED)).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(3);
    expect(loadMore()).toBeEnabled();
  });

  it('una recarga en curso no se espera: se sustituye, porque pudo pedirse antes de la exportación', async () => {
    const { list, signal } = await setupPending(async ({ queryClient }) => {
      act(() => void queryClient.invalidateQueries({ queryKey: ['audit-log'] }));
    });
    expect(await within(await findTable()).findByText(EXPORTED)).toBeInTheDocument();
    expect(signal.aborted).toBe(true);
    expect(list).toHaveBeenCalledTimes(3);
  });
});
