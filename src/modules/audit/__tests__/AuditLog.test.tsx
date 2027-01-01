import { act, isInaccessible, screen, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import { createMockRbacApi } from '@/modules/rbac/mocks';
import { notify } from '@/shared/ui/toast';
import {
  ACTOR,
  EVENT,
  LOG,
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

/**
 * Muchos tests de auditoría consultan con `hidden: true` (ver `FAST` en `helpers.tsx`) y no verían un control oculto a los lectores de
 * pantalla. Aquí cada control se consulta una vez de forma estricta: `hidden: false` no encuentra nada dentro de un `aria-hidden`.
 */
describe('los controles son accesibles', () => {
  const STRICT = { hidden: false } as const;

  it('«Cargar más», «Exportar CSV» y el enlace al detalle', async () => {
    const { api, list } = mockApi();
    list.mockResolvedValue(pageOf([EVENT], 'c1'));
    renderAudit(api);
    await findTable();
    expect(screen.getByRole('button', { name: 'Cargar más', ...STRICT })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Exportar CSV', ...STRICT })).toBeEnabled();
    expect(screen.getByRole('link', { name: /^Cambio de permisos de rol, ver detalle del/, ...STRICT })).toBeInTheDocument();
  });

  it('«Reintentar» al cargar más', async () => {
    const { api, list } = mockApi();
    list.mockResolvedValueOnce(pageOf([EVENT], 'c1')).mockRejectedValueOnce(failure('req-1'));
    const { user } = renderAudit(api);
    await findTable();
    await user.click(loadMore());
    expect(await screen.findByText('No pudimos cargar más eventos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar', ...STRICT })).toBeEnabled();
  });

  it('los filtros y sus botones', async () => {
    renderAudit(mockApi([EVENT]).api, `${LOG}?outcome=succeeded`);
    await findTable();
    const form = within(screen.getByRole('form', { name: 'Filtros', ...STRICT }));
    for (const name of ['Tipo de recurso', 'Acción', 'Resultado']) {
      expect(form.getByRole('combobox', { name, ...STRICT })).toBeEnabled();
    }
    for (const name of ['Actor (id)', 'Recurso (id)']) {
      expect(form.getByRole('textbox', { name, ...STRICT })).toBeEnabled();
    }
    // Un campo de fecha no tiene rol con el que buscarlo.
    for (const label of ['Desde', 'Hasta']) {
      expect(isInaccessible(form.getByLabelText(label))).toBe(false);
    }
    expect(form.getByRole('button', { name: 'Aplicar filtros', ...STRICT })).toBeEnabled();
    expect(form.getByRole('button', { name: 'Limpiar filtros', ...STRICT })).toBeEnabled();
  });
});

describe('lista', () => {
  it('muestra las columnas y pide la primera página sin filtros', async () => {
    const { api, list } = mockApi([EVENT]);
    renderAudit(api);
    const table = await findTable();
    expect(screen.getByRole('table', { name: 'Eventos de auditoría' })).toBe(table);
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
