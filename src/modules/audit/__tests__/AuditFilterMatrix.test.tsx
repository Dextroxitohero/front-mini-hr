import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useNavigate } from 'react-router';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import { createMockRbacApi } from '@/modules/rbac/mocks';
import { installSimulatedClock, settle } from '@/modules/rbac/__tests__/simulated-clock';
import type { AuditEventListParams } from '..';
import { ACTOR, LOG, build, findTable, loadMore, main, mockApi, mockBrowserTimeZone, pageOf, renderAudit, rows } from './helpers';


/** 23:00 del 15 de diciembre en México, la zona de la sesión; en UTC ya es 16. */
const NOW = new Date('2026-12-16T05:00:00.000Z');
const TODAY_END = '2026-12-16T06:00:00.000Z';
const { createObjectURL, revokeObjectURL } = URL;

installSimulatedClock({ now: NOW });
beforeEach(() => {
  mockBrowserTimeZone('America/Mexico_City');
  provideRbacApi((session) => createMockRbacApi({ session }));
  // Descarga, que jsdom no implementa.
  Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});
afterEach(() => {
  Object.assign(URL, { createObjectURL, revokeObjectURL });
});
const cursorOf = (params: object) => `cursor:${JSON.stringify({ ...params, limit: 20 })}`;

function setup(search = '') {
  const { api, list } = mockApi();
  // Cada lista tiene su propio cursor: enviar el de otra se vería en la petición.
  const respond = async ({ cursor, ...params }: AuditEventListParams = {}) =>
    cursor ? pageOf(build(3).slice(2)) : pageOf(build(2), cursorOf(params));
  list.mockImplementation(respond);
  const exportEvents = jest.spyOn(api, 'exportEvents').mockResolvedValue('occurredAt\r\n');
  let navigate!: ReturnType<typeof useNavigate>;
  function Navigation() {
    navigate = useNavigate();
    return null;
  }
  const view = renderAudit(api, `${LOG}${search}`, { extra: <Navigation /> });
  return { ...view, list, exportEvents, go: (delta: number) => settle(() => navigate(delta)) };
}
type View = ReturnType<typeof setup>;

const field = (label: string) => main().getByLabelText(label);
const fill = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const apply = ({ user }: View) => user.click(main().getByRole('button', { name: 'Aplicar filtros' }));
const lastList = ({ list }: View) => list.mock.lastCall![0];

async function exported({ user, exportEvents }: View) {
  await user.click(main().getByRole('button', { name: 'Exportar CSV' }));
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Exportar' }));
  await waitFor(() => expect(exportEvents).toHaveBeenCalledTimes(1));
  return exportEvents.mock.calls[0]![0];
}

const VALID: [title: string, name: string, label: string, value: string, params: object][] = [
  ['actorId con caracteres especiales', 'actorId', 'Actor (id)', 'usr/1 & ñ', { actorId: 'usr/1 & ñ' }],
  ['actorId de 128 caracteres', 'actorId', 'Actor (id)', 'x'.repeat(128), { actorId: 'x'.repeat(128) }],
  ['resourceType', 'resourceType', 'Tipo de recurso', 'role-assignment', { resourceType: 'role-assignment' }],
  ['resourceId de 257 caracteres', 'resourceId', 'Recurso (id)', 'x'.repeat(257), { resourceId: 'x'.repeat(257) }],
  ['action', 'action', 'Acción', 'role.permissions.update', { action: 'role.permissions.update' }],
  ['outcome', 'outcome', 'Resultado', 'denied', { outcome: 'denied' }],
  // Una sola fecha: hasta hoy en la zona de la sesión, o los 30 días que acaban en ella.
  ['from, sin to', 'from', 'Desde', '2026-12-01', { from: '2026-12-01T06:00:00.000Z', to: TODAY_END }],
  ['to, sin from', 'to', 'Hasta', '2026-12-10', { from: '2026-11-11T06:00:00.000Z', to: '2026-12-11T06:00:00.000Z' }],
  // 366 días, el máximo.
  ['from, 366 días hasta hoy', 'from', 'Desde', '2025-12-15', { from: '2025-12-15T06:00:00.000Z', to: TODAY_END }],
];

const TOO_LONG = /como máximo 366 días/;
const ORDER = /no puede ser posterior/;

// El primero, porque es ligero: el primer test de cada archivo paga además el arranque.
it.each<[string, Record<string, string>, string, RegExp]>([
  ['actorId de 129 caracteres', { 'Actor (id)': 'x'.repeat(129) }, 'Actor (id)', /hasta 128 caracteres/],
  ['resourceId de 258 caracteres', { 'Recurso (id)': 'x'.repeat(258) }, 'Recurso (id)', /hasta 257 caracteres/],
  ['from posterior a hoy, sin to', { Desde: '2026-12-16' }, 'Desde', ORDER],
  ['367 días hasta hoy, sin to', { Desde: '2025-12-14' }, 'Desde', TOO_LONG],
])('%s en el formulario: no se aplica ni ese filtro ni los demás, y el foco va al campo', async (_label, invalid, label, reason) => {
  const view = setup();
  await findTable();
  Object.entries(invalid).forEach(([name, value]) => fill(name, value));
  fill('Resultado', 'denied');
  await apply(view);
  expect(field(label)).toHaveFocus();
  expect(field(label)).toHaveAccessibleDescription(reason);
  expect(view.location.current?.search).toBe('');
  expect(view.list).toHaveBeenCalledTimes(1);
});

describe.each(VALID)('solo %s', (_title, name, label, value, params) => {
  const search = `?${new URLSearchParams({ [name]: value })}`;

  it('desde el formulario: URL y petición, sin el cursor de la lista anterior', async () => {
    const view = setup();
    await findTable();
    await view.user.click(loadMore());
    await waitFor(() => expect(lastList(view)).toEqual({ limit: 20, cursor: cursorOf({}) }));
    await screen.findByText('1 evento nuevo. 3 en total.');

    fill(label, value);
    expect(view.list).toHaveBeenCalledTimes(2);
    await apply(view);
    await waitFor(() => expect(lastList(view)).toEqual({ ...params, limit: 20 }));
    expect(view.location.current?.search).toBe(search);
    await waitFor(async () => expect(rows(await findTable())).toHaveLength(2));
    expect(view.list).toHaveBeenCalledTimes(3);
  });

  it('«Cargar más» después de aplicarlo: con el cursor de la lista nueva', async () => {
    const view = setup();
    await findTable();
    fill(label, value);
    await apply(view);
    await waitFor(() => expect(lastList(view)).toEqual({ ...params, limit: 20 }));
    await findTable();
    await view.user.click(loadMore());
    await waitFor(() => expect(lastList(view)).toEqual({ ...params, limit: 20, cursor: cursorOf(params) }));
    expect(view.list).toHaveBeenCalledTimes(3);
  });

  it('desde la dirección: se muestra en su campo, y la lista y la exportación piden lo mismo', async () => {
    const view = setup(search);
    await findTable();
    expect(field(label)).toHaveValue(value);
    expect(view.list.mock.calls.map(([sent]) => sent)).toEqual([{ ...params, limit: 20 }]);
    expect(await exported(view)).toEqual(params);
  });
});

it.each<[string, Record<string, string>, string[], RegExp]>([
  ['actorId de 129 caracteres', { actorId: 'x'.repeat(129) }, ['Actor (id)'], /hasta 128 caracteres/],
  ['actorId con un carácter de control', { actorId: 'a\u0007b' }, ['Actor (id)'], /caracteres de control/],
  ['resourceType desconocido', { resourceType: 'valor-raro' }, ['Tipo de recurso'], /Elige una opción/],
  ['resourceId de 258 caracteres', { resourceId: 'x'.repeat(258) }, ['Recurso (id)'], /hasta 257 caracteres/],
  ['action desconocida', { action: 'valor-raro' }, ['Acción'], /Elige una opción/],
  ['outcome desconocido', { outcome: 'valor-raro' }, ['Resultado'], /Elige una opción/],
  ['from imposible', { from: '2026-02-30' }, ['Desde'], /fecha válida/],
  ['to con hora', { to: '2026-12-01T00:00:00Z' }, ['Hasta'], /fecha válida/],
  ['from posterior a to', { from: '2026-12-02', to: '2026-12-01' }, ['Desde', 'Hasta'], ORDER],
  ['from posterior a hoy, sin to', { from: '2026-12-16' }, ['Desde'], ORDER],
  ['367 días', { from: '2025-12-14', to: '2026-12-15' }, ['Desde', 'Hasta'], TOO_LONG],
  ['367 días hasta hoy, sin to', { from: '2025-12-14' }, ['Desde'], TOO_LONG],
])('%s en la dirección: no se envía en la lista ni en la exportación, y se avisa', async (_label, invalid, labels, reason) => {
  const view = setup(`?${new URLSearchParams(invalid)}`);
  await findTable();
  expect(view.list.mock.calls.map(([sent]) => sent)).toEqual([{ limit: 20 }]);
  const notice = screen.getByText(/Ignoramos los filtros/).closest('[role="status"]') as HTMLElement;
  const items = within(notice).getAllByRole('listitem').map((item) => item.textContent);
  expect(items.map((item) => item?.split(':')[0])).toEqual(labels);
  items.forEach((item) => expect(item).toMatch(reason));
  expect(await exported(view)).toEqual({});
});

describe('«Atrás» y «Adelante»', () => {
  async function expectFilters(view: View, search: string, actor: string, outcome: string, params: object) {
    expect(view.location.current?.search).toBe(search);
    expect(field('Actor (id)')).toHaveValue(actor);
    expect(field('Resultado')).toHaveValue(outcome);
    await waitFor(() => expect(lastList(view)).toEqual({ ...params, limit: 20 }));
    await waitFor(async () => expect(rows(await findTable())).toHaveLength(2));
  }

  it('«Atrás» restaura el formulario y la petición, sin el cursor de «Cargar más»', async () => {
    const view = setup('?outcome=denied');
    await findTable();
    await view.user.click(loadMore());
    await screen.findByText('1 evento nuevo. 3 en total.');
    fill('Actor (id)', ACTOR);
    await apply(view);
    await waitFor(() => expect(lastList(view)).toEqual({ actorId: ACTOR, outcome: 'denied', limit: 20 }));
    await view.go(-1);
    await expectFilters(view, '?outcome=denied', '', 'denied', { outcome: 'denied' });
  });

  it('hasta quitar todos los filtros, y «Adelante» los devuelve también a la exportación', async () => {
    const view = setup();
    await findTable();
    fill('Resultado', 'denied');
    await apply(view);
    await waitFor(() => expect(lastList(view)).toEqual({ outcome: 'denied', limit: 20 }));
    await view.go(-1);
    await expectFilters(view, '', '', '', {});
    await view.go(1);
    await expectFilters(view, '?outcome=denied', '', 'denied', { outcome: 'denied' });
    expect(await exported(view)).toEqual({ outcome: 'denied' });
  });
});

it('al cambiar los filtros con «Atrás», el foco que estaba en una fila pasa al contenedor de la lista', async () => {
  const view = setup();
  await findTable();
  fill('Resultado', 'denied');
  await apply(view);
  await waitFor(() => expect(view.list).toHaveBeenCalledTimes(2));
  const link = within(await findTable()).getAllByRole('link')[0]!;
  act(() => link.focus());
  await view.go(-1);
  expect(link).not.toBeInTheDocument();
  expect(main().getByRole('group', { name: 'Eventos' })).toHaveFocus();
});
