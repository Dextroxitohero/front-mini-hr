import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { provideRbacApi, type RenderAppRoutesOptions } from '@/app/__tests__/render-app-routes';
import { createMockError, createMockRbacApi, deriveAuthorizationContext } from '@/modules/rbac/mocks';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';
import { notify } from '@/shared/ui/toast';
import type { AuditApi } from '..';
import {
  ACTOR,
  EVENT,
  LOG,
  SESSION,
  cached,
  failure,
  findTable,
  main,
  mockApi,
  mockBrowserTimeZone,
  renderAudit,
  unauthenticated,
  unavailable,
} from './helpers';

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

const readBlob = (blob: Blob) =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsText(blob);
  });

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
  const promise = new Promise<string>((done) => (resolve = done));
  return { promise, resolve };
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
    await user.clear(main().getByLabelText('Actor (id)'));
    await user.type(main().getByLabelText('Actor (id)'), 'otro-actor');
    await user.selectOptions(main().getByLabelText('Resultado'), 'Denegado');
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

    await confirmExport(user);
    await waitFor(() => expect(downloads).toHaveLength(2));
  });

  const tooLarge = (details?: Parameters<typeof createMockError>[0]['details']) =>
    createMockError({ status: 422, code: 'AUDIT_EXPORT_TOO_LARGE', requestId: 'req-422', details });
  it.each([
    ['422 con límite', tooLarge([{ field: 'query', issue: 'too_long', limit: 10_000 }]), /Supera el máximo de 10,000 eventos por archivo\. Acota los filtros.*req-422/],
    ['422 sin límite', tooLarge(), /Supera el máximo de eventos por archivo\. Acota los filtros/],
    ['422 con un límite no válido', tooLarge([{ limit: '<b>' }]), /Supera el máximo de eventos por archivo/],
    ['401', unauthenticated(), /Tu sesión no es válida.*req-401/],
    ['403', createMockError({ status: 403, code: 'FORBIDDEN' }), /No tienes permiso para exportar la auditoría/],
    ['503', unavailable(), /Servicio de auditoría no disponible.*req-503/],
    ['500', failure('req-500'), /No pudimos exportar la auditoría.*req-500/],
    ['red', createMockError({ status: 0, code: 'NETWORK_ERROR', message: 'No pudimos conectar con el servidor.' }), /No pudimos conectar con el servidor/],
  ])('%s: se muestra con el foco en el mensaje, sin toast, sin descarga y sin reintento; la lista sigue', async (_label, error, text) => {
    const notifyError = jest.fn();
    const { user, exportEvents } = setup(LOG, { queryClient: createTestQueryClient({ notifyError }) });
    exportEvents.mockRejectedValueOnce(error);
    await confirmExport(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    await waitFor(() => expect(main().getByRole('group', { name: 'Error de la exportación' })).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(exportEvents).toHaveBeenCalledTimes(1);
    expect(notifyError).not.toHaveBeenCalled();
    expect(createUrl).not.toHaveBeenCalled();
    expect(await findTable()).toHaveTextContent(ACTOR);

    // Volver a exportar quita el error.
    await confirmExport(user);
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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

describe('exportación en curso', () => {
  it.each(['perder el permiso', 'cambiar de sesión'])('%s la cancela y no descarga nada', async (cause) => {
    const effective = grant('audit:read', 'audit:export');
    let signIn!: (session: Session) => void;
    function Controls() {
      signIn = useSession().signIn;
      return null;
    }
    const { user, exportEvents, queryClient } = setup(LOG, { extra: <Controls /> });
    const { promise, resolve } = deferred();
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
    // Aunque el adaptador ignore la cancelación.
    await act(async () => resolve(CSV));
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
  const { items } = await api.listEvents({ action: 'audit-export.create' });
  expect(items).toHaveLength(1);
});
