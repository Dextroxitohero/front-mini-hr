import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import { createMockRbacApi } from '@/modules/rbac/mocks';
import { notify } from '@/shared/ui/toast';
import {
  ACTOR,
  EVENT,
  LOG,
  build,
  cells,
  failure,
  findTable,
  loadMore,
  main,
  mockApi,
  mockBrowserTimeZone,
  pageOf,
  refocusWindow,
  renderAudit,
  rows,
  unauthenticated,
  unavailable,
} from './helpers';

beforeEach(() => {
  provideRbacApi((session) => createMockRbacApi({ session }));
});
afterEach(() => focusManager.setFocused(undefined));

describe('lista', () => {
  it('muestra las columnas y pide la primera página sin filtros', async () => {
    const { api, list } = mockApi([EVENT]);
    renderAudit(api);
    const table = await findTable();
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Fecha',
      'Actor',
      'Acción',
      'Recurso',
      'Resultado',
      'Folio (requestId)',
    ]);
    expect(cells(rows(table)[0]!).slice(1)).toEqual([
      `Usuario ${ACTOR}`,
      'Cambio de permisos de rolrole.permissions.update',
      'Rol role-1',
      'Realizado',
      'req-evento-1',
    ]);
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ limit: 20 }, { signal: expect.any(AbortSignal) });
    expect(screen.getByText('Periodo: últimos 30 días.')).toBeInTheDocument();
  });

  it('denegado con motivo, valores null y códigos desconocidos tal cual', async () => {
    const denied = { ...EVENT, outcome: 'denied', reason: 'permission_not_held', resourceId: null, requestId: null };
    const odd = {
      ...EVENT,
      id: 'evt-2',
      occurredAt: new Date(Date.now() - 7_200_000).toISOString(),
      actor: { type: 'robot', id: null },
      action: 'constructor',
      resourceType: 'tenant',
      outcome: 'partial',
    };
    renderAudit(mockApi([denied, odd]).api);
    const [first, second] = rows(await findTable());
    expect(cells(first!).slice(3)).toEqual(['Rol —', 'DenegadoMotivo: permission_not_held', '—']);
    expect(within(first!).queryByRole('button')).not.toBeInTheDocument();
    expect(cells(second!).slice(1, 5)).toEqual(['robot —', 'constructor', 'tenant role-1', 'partial']);
  });

  it.each([
    ['America/Mexico_City', 'America/Mexico_City', /^15 dic 2026.*9:30:05/],
    ['UTC', 'UTC', /^16 dic 2026.*3:30:05/],
    ['Etc/GMT+6', 'UTC', /^16 dic 2026.*3:30:05/],
  ])('con el navegador en %s, fechas en %s', async (browser, applied, expected) => {
    mockBrowserTimeZone(browser);
    const { api, list } = mockApi();
    const event = { ...EVENT, occurredAt: '2026-12-16T03:30:05.000Z' };
    list.mockResolvedValue(pageOf([event]));
    renderAudit(api);
    expect(within(await findTable()).getByText(expected)).toHaveAttribute('title', `${event.occurredAt} (${applied})`);
    expect(screen.getByText(`Fechas en la zona horaria ${applied}.`)).toBeInTheDocument();
  });

  it('no pinta un evento de otro ámbito ni repite un id', async () => {
    const { api, list } = mockApi();
    list.mockResolvedValue(pageOf([EVENT, { ...EVENT, id: 'ajeno', tenantId: 'otro' }, { ...EVENT, id: 'plataforma', tenantId: null }, EVENT]));
    renderAudit(api);
    expect(rows(await findTable())).toHaveLength(1);
  });

  it('copia el folio; si no puede, lo dice', async () => {
    const success = jest.spyOn(notify, 'success').mockReturnValue('');
    const error = jest.spyOn(notify, 'error').mockReturnValue('');
    const { user } = renderAudit(mockApi([EVENT]).api);
    const button = within(await findTable()).getByRole('button', { name: 'Copiar folio req-evento-1' });
    await user.click(button);
    expect(await navigator.clipboard.readText()).toBe('req-evento-1');
    expect(success).toHaveBeenCalledWith('Folio copiado');

    jest.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denegado'));
    await user.click(button);
    expect(error).toHaveBeenCalledWith('No pudimos copiar el folio', expect.anything());
  });

  it('carga y vacío, con y sin filtros', async () => {
    const { api, list } = mockApi([]);
    let respond!: (page: ReturnType<typeof pageOf>) => void;
    list.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    const { user } = renderAudit(api);
    expect(await screen.findByText('Cargando eventos de auditoría…')).toBeInTheDocument();
    await act(async () => respond(pageOf([])));
    expect(await screen.findByText('No hay eventos en los últimos 30 días')).toBeInTheDocument();

    await user.selectOptions(main().getByLabelText('Resultado'), 'Denegado');
    await user.click(main().getByRole('button', { name: 'Aplicar filtros' }));
    expect(await screen.findByText('Ningún evento coincide con los filtros')).toBeInTheDocument();
  });

  it.each([
    ['500', failure('req-500'), 'No pudimos cargar la auditoría'],
    ['401', unauthenticated(), 'Tu sesión no es válida'],
    ['503', unavailable(), 'Servicio de auditoría no disponible'],
  ])('%s: aviso, folio y «Reintentar» sin perder el foco', async (_label, error, text) => {
    const { api, list } = mockApi([EVENT]);
    list.mockRejectedValueOnce(error);
    const { user } = renderAudit(api);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert).toHaveTextContent(error.requestId);

    let respond!: (page: ReturnType<typeof pageOf>) => void;
    list.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Cargando eventos de auditoría…')).toBeInTheDocument();
    await act(async () => respond(pageOf([EVENT])));
    expect(rows(await findTable())).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(main().getByRole('group', { name: 'Eventos' })).toHaveFocus();
  });

  it('una recarga fallida conserva las filas, avisa y permite reintentar', async () => {
    const { api, list } = mockApi([EVENT]);
    const { user } = renderAudit(api);
    await findTable();
    list.mockRejectedValueOnce(failure('req-recarga'));
    refocusWindow();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos actualizar la auditoría');
    expect(rows(await findTable())).toHaveLength(1);
    list.mockReturnValueOnce(new Promise(() => undefined));
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Actualizando la auditoría…')).toBeInTheDocument();
  });
});

describe('dos clics en «Reintentar» lanzan una sola petición', () => {
  it.each([
    ['la primera carga', 'Cargando eventos de auditoría…', 0],
    ['la recarga', 'Actualizando la auditoría…', 20],
    ['la página siguiente', 'Cargando más eventos…', 20],
  ])('%s', async (kind, label, kept) => {
    const { api, list } = mockApi(build(25));
    if (kind === 'la primera carga') {
      list.mockRejectedValueOnce(failure('req-1'));
    }
    const { user } = renderAudit(api);
    if (kind !== 'la primera carga') {
      await findTable();
      list.mockRejectedValueOnce(failure('req-1'));
      if (kind === 'la recarga') {
        refocusWindow();
      } else {
        await user.click(loadMore());
      }
    }
    const button = await screen.findByRole('button', { name: 'Reintentar' });
    const before = list.mock.calls.length;

    let respond!: (page: ReturnType<typeof pageOf>) => void;
    list.mockReturnValue(new Promise((resolve) => (respond = resolve)));
    // En el mismo lote: el segundo clic llega antes de que el botón desaparezca.
    act(() => {
      button.click();
      button.click();
    });
    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(kept ? rows(await findTable()) : []).toHaveLength(kept);
    expect(main().getByRole('group', { name: 'Eventos' })).toHaveFocus();
    expect(list).toHaveBeenCalledTimes(before + 1);

    await act(async () => respond(pageOf([{ ...EVENT, id: 'nuevo' }])));
    await waitFor(() => expect(screen.queryByText(label)).not.toBeInTheDocument());
    expect(list).toHaveBeenCalledTimes(before + 1);
  });
});

describe('paginación', () => {
  it('«Cargar más» envía el cursor tal cual, anuncia y lleva el foco a la primera fila nueva', async () => {
    const { api, list } = mockApi(build(25));
    const { user } = renderAudit(api);
    const table = await findTable();
    expect(rows(table)).toHaveLength(20);
    await user.click(loadMore());
    await waitFor(() => expect(rows(table)).toHaveLength(25));
    expect(list).toHaveBeenLastCalledWith({ limit: 20, cursor: 'mock-audit-cursor:20' }, expect.anything());
    expect(rows(table)[20]).toHaveFocus();
    expect(screen.getByText('5 eventos nuevos. 25 en total.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
    // El anuncio deja de valer al recargar.
    list.mockReturnValueOnce(new Promise(() => undefined));
    refocusWindow();
    await waitFor(() => expect(screen.queryByText(/en total/)).not.toBeInTheDocument());
  });

  it('una página sin nada que mostrar no oculta «Cargar más»', async () => {
    const { api, list } = mockApi();
    list.mockResolvedValueOnce(pageOf([], 'c1')).mockResolvedValueOnce(pageOf([], 'c2')).mockResolvedValueOnce(pageOf([EVENT]));
    const { user } = renderAudit(api);
    expect(await screen.findByText(/Carga más para seguir buscando/)).toBeInTheDocument();
    await user.click(loadMore());
    expect(await screen.findByText('No hay eventos nuevos en esta página.')).toBeInTheDocument();
    expect(main().getByRole('group', { name: 'Eventos' })).toHaveFocus();
    await user.click(loadMore());
    expect(await screen.findByText('1 evento nuevo. 1 en total.')).toBeInTheDocument();
  });

  it('el foco no se mueve si el usuario ya está en otra parte', async () => {
    const { api, list } = mockApi(build(25));
    const { user } = renderAudit(api);
    await findTable();
    let respond!: (page: ReturnType<typeof pageOf>) => void;
    list.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    await user.click(loadMore());
    const field = main().getByLabelText('Actor (id)');
    act(() => field.focus());
    await act(async () => respond(pageOf([{ ...EVENT, id: 'nuevo' }])));
    expect(await screen.findByText(/21 en total/)).toBeInTheDocument();
    expect(field).toHaveFocus();
  });

  it('un 503 al cargar más conserva lo cargado y se puede reintentar', async () => {
    const { api, list } = mockApi(build(25));
    const { user } = renderAudit(api);
    const table = await findTable();
    list.mockRejectedValueOnce(unavailable());
    await user.click(loadMore());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Servicio de auditoría no disponible');
    expect(rows(table)).toHaveLength(20);

    let respond!: (page: ReturnType<typeof pageOf>) => void;
    list.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Cargando más eventos…')).toBeInTheDocument();
    await act(async () => respond(pageOf([{ ...EVENT, id: 'nuevo' }])));
    await waitFor(() => expect(rows(table)).toHaveLength(21));
  });
});

describe('filtros y URL', () => {
  const apply = () => main().getByRole('button', { name: 'Aplicar filtros' });

  it('ofrece los de la tarea y ninguno por tenant', async () => {
    renderAudit(mockApi([EVENT]).api);
    await findTable();
    const form = screen.getByRole('form', { name: 'Filtros' });
    expect([...form.querySelectorAll('label')].map((label) => label.textContent)).toEqual([
      'Actor (id)',
      'Tipo de recurso',
      'Recurso (id)',
      'Acción',
      'Resultado',
      'Desde',
      'Hasta',
    ]);
    expect(within(form).queryByRole('button', { name: 'Limpiar filtros' })).not.toBeInTheDocument();
  });

  it('cada filtro llega a la URL y a la petición, sin cursor; «Atrás» y «Limpiar» los quitan', async () => {
    mockBrowserTimeZone('America/Mexico_City');
    const { api, list } = mockApi(build(25));
    const { user, location } = renderAudit(api);
    await findTable();
    await user.click(loadMore());
    await screen.findByText(/25 en total/);

    await user.type(main().getByLabelText('Actor (id)'), ` ${ACTOR} `);
    await user.selectOptions(main().getByLabelText('Tipo de recurso'), 'Rol');
    await user.type(main().getByLabelText('Recurso (id)'), 'role-1');
    await user.selectOptions(main().getByLabelText('Acción'), 'Cambio de permisos de rol');
    await user.selectOptions(main().getByLabelText('Resultado'), 'Realizado');
    fireEvent.change(main().getByLabelText('Desde'), { target: { value: '2026-12-01' } });
    fireEvent.change(main().getByLabelText('Hasta'), { target: { value: '2026-12-15' } });
    // Nada se pide hasta aplicar.
    expect(list).toHaveBeenCalledTimes(2);
    await user.click(apply());

    const filters = { actorId: ACTOR, resourceType: 'role', resourceId: 'role-1', action: 'role.permissions.update', outcome: 'succeeded' };
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        { ...filters, from: '2026-12-01T06:00:00.000Z', to: '2026-12-16T06:00:00.000Z', limit: 20 },
        expect.anything(),
      ),
    );
    expect(Object.fromEntries(new URLSearchParams(location.current?.search))).toEqual({ ...filters, from: '2026-12-01', to: '2026-12-15' });
    expect(screen.getByText('Periodo: del 1 dic 2026 al 15 dic 2026.')).toBeInTheDocument();
    expect(main().getByLabelText('Actor (id)')).toHaveValue(ACTOR);
    expect(apply()).toHaveFocus();

    await user.click(main().getByRole('button', { name: 'Limpiar filtros' }));
    expect(location.current?.search).toBe('');
    expect(screen.getByRole('form', { name: 'Filtros' })).toHaveFocus();
    expect(main().getByLabelText('Actor (id)')).toHaveValue('');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ limit: 20 }, expect.anything()));
  });

  it('aplicar sin cambios no vuelve a navegar; lo escrito sin aplicar se puede limpiar', async () => {
    const { api, list } = mockApi([EVENT]);
    const { user, location } = renderAudit(api, `${LOG}?outcome=succeeded`);
    await findTable();
    const before = location.current;
    await user.click(apply());
    expect(location.current).toBe(before);
    await user.type(main().getByLabelText('Recurso (id)'), 'x');
    await user.click(main().getByRole('button', { name: 'Limpiar filtros' }));
    expect(main().getByLabelText('Recurso (id)')).toHaveValue('');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ limit: 20 }, expect.anything()));
  });

  it('periodo inválido en el formulario: no se aplica, explica el motivo y lleva el foco al campo', async () => {
    const { api, list } = mockApi([EVENT]);
    const { user, location } = renderAudit(api);
    await findTable();
    const from = main().getByLabelText('Desde');
    fireEvent.change(from, { target: { value: '2026-12-15' } });
    fireEvent.change(main().getByLabelText('Hasta'), { target: { value: '2026-12-01' } });
    await user.click(apply());
    expect(from).toHaveFocus();
    expect(from).toBeInvalid();
    expect(from).toHaveAccessibleDescription(/no puede ser posterior/);

    fireEvent.change(from, { target: { value: '2025-11-01' } });
    await user.click(apply());
    expect(from).toHaveAccessibleDescription(/como máximo 366 días/);
    expect(location.current?.search).toBe('');
    expect(list).toHaveBeenCalledTimes(1);

    fireEvent.change(from, { target: { value: '2026-11-30' } });
    await user.click(apply());
    expect(from).toBeValid();
    expect(location.current?.search).toBe('?from=2026-11-30&to=2026-12-01');
  });

  it('valores inválidos en la URL: se ignoran y se informa, sin repetirlos', async () => {
    const { api, list } = mockApi([EVENT]);
    const path = `${LOG}?action=valor-raro&outcome=succeeded&from=2026-12-15&to=2026-12-01&tenantId=otro`;
    const { user, location } = renderAudit(api, path);
    await findTable();
    expect(list).toHaveBeenCalledWith({ outcome: 'succeeded', limit: 20 }, expect.anything());
    const notice = screen.getByText(/Ignoramos los filtros/).closest('[role="status"]') as HTMLElement;
    expect(within(notice).getAllByRole('listitem').map((item) => item.textContent?.split(':')[0])).toEqual(['Acción', 'Desde', 'Hasta']);
    expect(notice).not.toHaveTextContent('valor-raro');

    await user.click(apply());
    expect(location.current?.search).toBe('?outcome=succeeded');
    expect(screen.queryByText(/Ignoramos los filtros/)).not.toBeInTheDocument();
  });

  it('un enlace con filtros los muestra, y el detalle permite volver sin perderlos', async () => {
    const { api } = mockApi([EVENT]);
    const { user, location } = renderAudit(api, `${LOG}?resourceType=role&resourceId=role-1`);
    await user.click(within(await findTable()).getByRole('link', { name: /^Cambio de permisos de rol, ver detalle del/ }));
    expect(location.current).toMatchObject({ pathname: `${LOG}/evt-1`, search: '?resourceType=role&resourceId=role-1' });
    await user.click(main().getByRole('link', { name: 'Volver a auditoría' }));
    expect(location.current).toMatchObject({ pathname: LOG, search: '?resourceType=role&resourceId=role-1' });
    expect(main().getByLabelText('Recurso (id)')).toHaveValue('role-1');
  });
});
