import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import { createMockRbacApi } from '@/modules/rbac/mocks';
import { installSimulatedClock } from '@/modules/rbac/__tests__/simulated-clock';
import {
  ACTOR,
  EVENT,
  LOG,
  findTable,
  main,
  mockApi,
  mockBrowserTimeZone,
  renderAudit,
} from './helpers';

// Como `FAST` en `helpers.tsx`: con el equipo cargado estos tests superaban los 5 s.
configure({ defaultHidden: true });
installSimulatedClock();

beforeEach(() => {
  provideRbacApi((session) => createMockRbacApi({ session }));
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

  const FILTERS = { actorId: ACTOR, resourceType: 'role', resourceId: 'role-1', action: 'role.permissions.update', outcome: 'succeeded' };

  it('todos los filtros juntos llegan a la URL y a la petición, y nada se pide hasta aplicar', async () => {
    mockBrowserTimeZone('America/Mexico_City');
    const { api, list } = mockApi([EVENT]);
    const { user, location } = renderAudit(api);
    await findTable();
    const draft = {
      'Actor (id)': ` ${ACTOR} `,
      'Tipo de recurso': 'role',
      'Recurso (id)': 'role-1',
      Acción: 'role.permissions.update',
      Resultado: 'succeeded',
      Desde: '2026-12-01',
      Hasta: '2026-12-15',
    };
    // Sin teclear: con el equipo cargado, cada pulsación acercaba el test a los 5 s.
    Object.entries(draft).forEach(([label, value]) => fireEvent.change(main().getByLabelText(label), { target: { value } }));
    expect(list).toHaveBeenCalledTimes(1);
    await user.click(apply());

    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        { ...FILTERS, from: '2026-12-01T06:00:00.000Z', to: '2026-12-16T06:00:00.000Z', limit: 20 },
        expect.anything(),
      ),
    );
    expect(Object.fromEntries(new URLSearchParams(location.current?.search))).toEqual({ ...FILTERS, from: '2026-12-01', to: '2026-12-15' });
    expect(screen.getByText('Periodo: del 1 dic 2026 al 15 dic 2026.')).toBeInTheDocument();
    expect(main().getByLabelText('Actor (id)')).toHaveValue(ACTOR);
    expect(apply()).toHaveFocus();
  });

  it.each([
    ['Tipo de recurso', 'Asignación de rol', '?resourceType=role-assignment'],
    ['Acción', 'Cambio de permisos de rol', '?action=role.permissions.update'],
    ['Resultado', 'Denegado', '?outcome=denied'],
  ])('«%s» se elige por su etiqueta, no por el código, y aplica el código', async (filter, label, search) => {
    const { user, location } = renderAudit(mockApi([EVENT]).api);
    await findTable();
    const select = main().getByLabelText<HTMLSelectElement>(filter);
    // Ninguna opción, tampoco las que no se eligen aquí, muestra su código.
    expect([...select.options].filter((option) => option.text === option.value)).toEqual([]);
    await user.selectOptions(select, within(select).getByText(label));
    expect(select).toHaveDisplayValue(label);
    await user.click(apply());
    expect(location.current?.search).toBe(search);
  });

  it('«Limpiar filtros» los quita todos, con el foco en el formulario', async () => {
    const { api, list } = mockApi([EVENT]);
    const { user, location } = renderAudit(api, `${LOG}?${new URLSearchParams(FILTERS)}`);
    await findTable();
    await user.click(main().getByRole('button', { name: 'Limpiar filtros' }));
    expect(location.current?.search).toBe('');
    expect(screen.getByRole('form', { name: 'Filtros' })).toHaveFocus();
    expect(main().getByLabelText('Actor (id)')).toHaveValue('');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ limit: 20 }, expect.anything()));
  });

  it('aplicar sin cambios no vuelve a navegar', async () => {
    const { user, location } = renderAudit(mockApi([EVENT]).api, `${LOG}?outcome=succeeded`);
    await findTable();
    const before = location.current;
    await user.click(apply());
    expect(location.current).toBe(before);
  });

  it('lo escrito sin aplicar se puede limpiar', async () => {
    const { api, list } = mockApi([EVENT]);
    const { user } = renderAudit(api, `${LOG}?outcome=succeeded`);
    await findTable();
    fireEvent.change(main().getByLabelText('Recurso (id)'), { target: { value: 'x' } });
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
