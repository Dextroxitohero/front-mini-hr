import { act, configure, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import { installSimulatedClock, setupUser } from '@/modules/rbac/__tests__/simulated-clock';
import { createMockRbacApi } from '@/modules/rbac/mocks';
import {
  EVENT,
  build,
  failure,
  findTable,
  loadMore,
  main,
  mockApi,
  pageOf,
  refocusWindow,
  renderAudit,
  rows,
  unavailable,
} from './helpers';

// Como `FAST` en `helpers.tsx`: con el equipo cargado estos tests superaban los 5 s.
configure({ defaultHidden: true });

installSimulatedClock();
beforeEach(() => {
  provideRbacApi((session) => createMockRbacApi({ session }));
});
afterEach(() => focusManager.setFocused(undefined));

const render = (api: Parameters<typeof renderAudit>[0]) => {
  renderAudit(api);
  return { user: setupUser() };
};

/** Páginas cortas: pintar las 20 filas reales en cada paso era lo que más tardaba. */
function mockTwoPages() {
  const mocked = mockApi();
  mocked.list.mockImplementation(async ({ cursor } = {}) => (cursor === 'c1' ? pageOf(build(5).slice(3)) : pageOf(build(3), 'c1')));
  return mocked;
}

describe('dos clics en «Reintentar» lanzan una sola petición', () => {
  it.each([
    ['la primera carga', 'Cargando eventos de auditoría…', 0],
    ['la recarga', 'Actualizando la auditoría…', 3],
    ['la página siguiente', 'Cargando más eventos…', 3],
  ])('%s', async (kind, label, kept) => {
    const { api, list } = mockTwoPages();
    if (kind === 'la primera carga') {
      list.mockRejectedValueOnce(failure('req-1'));
    }
    const { user } = render(api);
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
    const { api, list } = mockTwoPages();
    const { user } = render(api);
    const table = await findTable();
    expect(rows(table)).toHaveLength(3);
    await user.click(loadMore());
    await waitFor(() => expect(rows(table)).toHaveLength(5));
    expect(list).toHaveBeenLastCalledWith({ limit: 20, cursor: 'c1' }, expect.anything());
    expect(rows(table)[3]).toHaveFocus();
    expect(screen.getByText('2 eventos nuevos. 5 en total.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
    // El anuncio deja de valer al recargar.
    list.mockReturnValueOnce(new Promise(() => undefined));
    refocusWindow();
    await waitFor(() => expect(screen.queryByText(/en total/)).not.toBeInTheDocument());
  });

  it('una página sin nada que mostrar no oculta «Cargar más»', async () => {
    const { api, list } = mockApi();
    list.mockResolvedValueOnce(pageOf([], 'c1')).mockResolvedValueOnce(pageOf([], 'c2')).mockResolvedValueOnce(pageOf([EVENT]));
    const { user } = render(api);
    expect(await screen.findByText(/Carga más para seguir buscando/)).toBeInTheDocument();
    await user.click(loadMore());
    expect(await screen.findByText('No hay eventos nuevos en esta página.')).toBeInTheDocument();
    expect(main().getByRole('group', { name: 'Eventos' })).toHaveFocus();
    await user.click(loadMore());
    expect(await screen.findByText('1 evento nuevo. 1 en total.')).toBeInTheDocument();
  });

  it('el foco no se mueve si el usuario ya está en otra parte', async () => {
    const { api, list } = mockTwoPages();
    const { user } = render(api);
    await findTable();
    let respond!: (page: ReturnType<typeof pageOf>) => void;
    list.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    await user.click(loadMore());
    const field = main().getByLabelText('Actor (id)');
    act(() => field.focus());
    await act(async () => respond(pageOf([{ ...EVENT, id: 'nuevo' }])));
    expect(await screen.findByText(/4 en total/)).toBeInTheDocument();
    expect(field).toHaveFocus();
  });

  it('un 503 al cargar más conserva lo cargado y se puede reintentar', async () => {
    const { api, list } = mockTwoPages();
    const { user } = render(api);
    const table = await findTable();
    list.mockRejectedValueOnce(unavailable());
    await user.click(loadMore());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Servicio de auditoría no disponible');
    expect(rows(table)).toHaveLength(3);

    let respond!: (page: ReturnType<typeof pageOf>) => void;
    list.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Cargando más eventos…')).toBeInTheDocument();
    await act(async () => respond(pageOf([{ ...EVENT, id: 'nuevo' }])));
    await waitFor(() => expect(rows(table)).toHaveLength(4));
  });
});
