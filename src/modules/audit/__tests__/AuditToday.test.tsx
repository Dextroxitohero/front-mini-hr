import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import { createMockRbacApi } from '@/modules/rbac/mocks';
import { LOG, findTable, main, mockApi, mockBrowserTimeZone, renderAudit } from './helpers';

/** 23:58 del 15 de diciembre en México; en UTC ya es 16. */
const BEFORE_MIDNIGHT = new Date('2026-12-16T05:58:00.000Z');
const AFTER_MIDNIGHT = new Date('2026-12-16T06:00:30.000Z');

beforeEach(() => {
  // Antes que el reloj: los temporizadores simulados sustituyen `Intl.DateTimeFormat` y dejarían la zona sin efecto.
  mockBrowserTimeZone('America/Mexico_City');
  // El reloj avanza también en tiempo real: lo necesitan `userEvent` y las esperas.
  jest.useFakeTimers({ now: BEFORE_MIDNIGHT, advanceTimers: true });
  provideRbacApi((session) => createMockRbacApi({ session }));
});
afterEach(() => jest.useRealTimers());

const from = () => main().getByLabelText('Desde');
const apply = () => main().getByRole('button', { name: 'Aplicar filtros' });

it('tras la medianoche se acepta «Desde» = hoy, aunque la página no se haya enterado aún del cambio', async () => {
  const { api, list } = mockApi();
  const { user, location } = renderAudit(api);
  await findTable();
  fireEvent.change(from(), { target: { value: '2026-12-16' } });
  await user.click(apply());
  expect(from()).toHaveAccessibleDescription(/no puede ser posterior/);

  // Cambia la hora sin disparar temporizadores.
  jest.setSystemTime(AFTER_MIDNIGHT);
  await user.click(apply());
  expect(from()).toBeValid();
  expect(location.current?.search).toBe('?from=2026-12-16');
  expect(screen.getByText('Periodo: del 16 dic 2026 al 16 dic 2026.')).toBeInTheDocument();
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      { from: '2026-12-16T06:00:00.000Z', to: '2026-12-17T06:00:00.000Z', limit: 20 },
      expect.anything(),
    ),
  );
});

it.each([
  ['con la página abierta', () => jest.advanceTimersByTime(180_000)],
  [
    'al volver a la pestaña',
    () => {
      jest.setSystemTime(AFTER_MIDNIGHT);
      document.dispatchEvent(new Event('visibilitychange'));
    },
  ],
])('«Desde» sin «Hasta» incluye el día nuevo %s; antes, la consulta no cambia', async (_label, passMidnight) => {
  const { api, list } = mockApi();
  renderAudit(api, `${LOG}?from=2026-12-10`);
  await findTable();
  act(() => void jest.advanceTimersByTime(61_000));
  fireEvent.change(from(), { target: { value: '2026-12-11' } });
  expect(list).toHaveBeenCalledTimes(1);
  expect(list).toHaveBeenCalledWith(
    { from: '2026-12-10T06:00:00.000Z', to: '2026-12-16T06:00:00.000Z', limit: 20 },
    expect.anything(),
  );

  act(() => void passMidnight());
  expect(screen.getByText('Periodo: del 10 dic 2026 al 16 dic 2026.')).toBeInTheDocument();
  // Lo escrito sin aplicar se conserva.
  expect(from()).toHaveValue('2026-12-11');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(list).toHaveBeenLastCalledWith(
    { from: '2026-12-10T06:00:00.000Z', to: '2026-12-17T06:00:00.000Z', limit: 20 },
    expect.anything(),
  );
});

it.each([
  ['en la lista: pasa a su contenedor', async () => within(await findTable()).getAllByRole('link')[0]!, () => main().getByRole('group', { name: 'Eventos' })],
  ['en un filtro: se queda donde está', async () => from(), from],
  ['en ninguna parte: no se mueve', async () => null, () => document.body],
])('al cambiar de día, con el foco %s', async (_label, target, expected) => {
  const { api, list } = mockApi();
  renderAudit(api, `${LOG}?from=2026-12-10`);
  await findTable();
  const element = await target();
  act(() => element?.focus());
  act(() => void jest.advanceTimersByTime(180_000));
  expect(expected()).toHaveFocus();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  await findTable();
  expect(expected()).toHaveFocus();
});

it.each([
  ['en la lista: pasa a su contenedor', async () => within(await findTable()).getAllByRole('link')[0]!, () => main().getByRole('group', { name: 'Eventos' })],
  ['en un filtro: se queda donde está', async () => from(), from],
])('un periodo de 366 días pasa a 367 y deja de aplicarse, con el foco %s', async (_label, target, expected) => {
  const { api, list } = mockApi();
  renderAudit(api, `${LOG}?from=2025-12-15`);
  await findTable();
  expect(screen.getByText('Periodo: del 15 dic 2025 al 15 dic 2026.')).toBeInTheDocument();
  const element = await target();
  act(() => element.focus());
  act(() => void jest.advanceTimersByTime(180_000));
  expect(screen.getByText('Periodo: últimos 30 días.')).toBeInTheDocument();
  expect(screen.getByText(/como máximo 366 días/)).toBeInTheDocument();
  expect(expected()).toHaveFocus();
  await waitFor(() => expect(list).toHaveBeenLastCalledWith({ limit: 20 }, expect.anything()));
  await findTable();
  expect(expected()).toHaveFocus();
});

it('sin fechas, o con «Hasta», el cambio de día no vuelve a pedir la lista', async () => {
  const { api, list } = mockApi();
  renderAudit(api, `${LOG}?from=2026-12-10&to=2026-12-15`);
  await findTable();
  act(() => void jest.advanceTimersByTime(180_000));
  expect(screen.getByText('Periodo: del 10 dic 2026 al 15 dic 2026.')).toBeInTheDocument();
  expect(list).toHaveBeenCalledTimes(1);
});
