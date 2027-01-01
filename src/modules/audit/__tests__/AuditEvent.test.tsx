import { screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import { createMockError, createMockRbacApi } from '@/modules/rbac/mocks';
import type { AuditEvent } from '..';
import {
  ACTOR,
  DENIED,
  EVENT,
  LOG,
  cached,
  failure,
  findTable,
  forbidden,
  main,
  mockApi,
  mockBrowserTimeZone,
  refocusWindow,
  renderAudit,
  rows,
  cells,
  unauthenticated,
  unavailable,
} from './helpers';

const DETAIL = `${LOG}/evt-1`;
const field = (term: string) => main().getByText(term, { selector: 'dt' }).nextElementSibling;

beforeEach(() => {
  provideRbacApi((session) => createMockRbacApi({ session }));
});
afterEach(() => focusManager.setFocused(undefined));

it('muestra los campos de §13.1 y los cambios, sin ningún valor', async () => {
  mockBrowserTimeZone('America/Mexico_City');
  const { api, get } = mockApi();
  get.mockResolvedValue({
    ...EVENT,
    occurredAt: '2026-12-16T03:30:05.000Z',
    companyId: 'empresa-1',
    outcome: 'denied',
    reason: 'permission_not_held',
    payload: 'SECRETO',
    changes: [
      { field: 'permissions', change: 'added', after: 'SECRETO' },
      { field: 'permissions', change: 'removed' },
      { field: 'name', change: 'updated' },
      { field: 'description', change: 'unset' },
      { field: 'type', change: 'set' },
      { field: 'otro', change: 'unknown' },
    ],
  } as AuditEvent);
  const { container } = renderAudit(api, DETAIL);
  const table = await screen.findByRole('table', { name: 'Campos cambiados' });
  expect(rows(table).map(cells)).toEqual([
    ['permissions', 'Añadido'],
    ['permissions', 'Quitado'],
    ['name', 'Modificado'],
    ['description', 'Vaciado'],
    ['type', 'Asignado'],
    ['otro', 'Otro cambio'],
  ]);
  expect(main().getAllByRole('term').map((term) => [term.textContent, field(term.textContent!)?.textContent])).toEqual([
    ['Id del evento', 'evt-1'],
    ['Fecha', expect.stringMatching(/^15 dic 2026.*9:30:05/)],
    ['Actor', `Usuario ${ACTOR}`],
    ['Acción', 'Cambio de permisos de rol role.permissions.update'],
    ['Recurso', 'Rol role-1'],
    ['Resultado', 'DenegadoMotivo: permission_not_held'],
    ['Tenant', 'mock-tenant'],
    ['Empresa', 'empresa-1'],
    ['Folio (requestId)', 'req-evento-1'],
  ]);
  expect(container.innerHTML).not.toContain('SECRETO');
  expect(get).toHaveBeenCalledWith('evt-1', { signal: expect.any(AbortSignal) });
});

it('sin cambios, con una acción desconocida; el id opaco se codifica en la ruta', async () => {
  const { api, get } = mockApi([{ ...EVENT, id: 'a/b?c', action: 'role.archive', resourceId: null, changes: [] }]);
  const { user } = renderAudit(api);
  await user.click(within(await findTable()).getByRole('link'));
  expect(await screen.findByText('Sin cambios de campos')).toBeInTheDocument();
  expect(get).toHaveBeenCalledWith('a/b?c', expect.anything());
  expect(field('Acción')).toHaveTextContent(/^role\.archive$/);
  expect(field('Recurso')).toHaveTextContent('Rol —');
  expect(field('Empresa')).toHaveTextContent('—');
});

it.each(['no-existe', 'mock-audit-other-tenant-001', 'mock-audit-platform-001'])('404 (%s): «No encontrado», con el mismo texto', async (id) => {
  renderAudit(mockApi().api, `${LOG}/${id}`);
  const alert = await screen.findByRole('alert');
  expect(within(alert).getByRole('heading')).toHaveTextContent(/^No encontrado$/);
  expect(alert).toHaveTextContent('No encontramos el evento que buscas.');
  expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
});

it('si el servidor devolviera un evento de otro ámbito, no se muestra ni se guarda', async () => {
  const { api, get } = mockApi();
  get.mockResolvedValue({ ...EVENT, tenantId: 'otro' });
  const { queryClient } = renderAudit(api, DETAIL);
  expect(await screen.findByRole('alert')).toHaveTextContent('No encontrado');
  expect(cached(queryClient)).not.toContain(ACTOR);
});

it.each([
  ['404', createMockError({ status: 404, code: 'NOT_FOUND' }), 'No encontrado'],
  ['403', forbidden(), DENIED],
  ['401', unauthenticated(), 'Tu sesión no es válida'],
])('%s al recargar: retira el evento ya cargado, también tras un 500', async (_label, error, text) => {
  const { api, get } = mockApi([EVENT]);
  const { queryClient } = renderAudit(api, DETAIL);
  await main().findByText(ACTOR);
  get.mockRejectedValueOnce(error);
  refocusWindow();
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
  expect(cached(queryClient)).not.toContain(ACTOR);
  get.mockRejectedValueOnce(failure('req-despues'));
  refocusWindow();
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('req-despues'));
  expect(screen.queryByText(ACTOR)).not.toBeInTheDocument();
});

it.each([
  ['500', failure('req-detalle'), 'No pudimos cargar el evento'],
  ['503', unavailable(), 'Servicio de auditoría no disponible'],
])('%s al cargar: folio y «Reintentar» con el foco en el título', async (_label, error, text) => {
  const { api, get } = mockApi([EVENT]);
  get.mockRejectedValueOnce(error);
  const { user } = renderAudit(api, DETAIL);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(text);
  expect(alert).toHaveTextContent(error.requestId);
  await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
  expect(await main().findByText(ACTOR)).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Detalle del evento' })).toHaveFocus();
});

it('una recarga fallida conserva el evento y avisa', async () => {
  const { api, get } = mockApi([EVENT]);
  const { user } = renderAudit(api, DETAIL);
  await main().findByText(ACTOR);
  get.mockRejectedValueOnce(failure('req-recarga'));
  refocusWindow();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('No pudimos actualizar el evento');
  get.mockReturnValueOnce(new Promise(() => undefined));
  await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('Actualizando el evento…')).toBeInTheDocument();
  expect(main().getByText(ACTOR)).toBeInTheDocument();
});
