import { screen, waitFor, within } from '@testing-library/react';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import { createMockRbacApi } from '@/modules/rbac/mocks';
import { LOG, cells, findTable, main, mockApi, renderAudit, rows } from './helpers';

beforeEach(() => {
  provideRbacApi((session) => createMockRbacApi({ session }));
});

const nav = () => within(main().getByRole('navigation', { name: 'Historial de roles' }));

it('alterna entre roles y asignaciones: conserva actor, resultado y fechas, y quita recurso y acción', async () => {
  const { api, list } = mockApi();
  const common = 'outcome=succeeded&from=2026-12-01&to=2026-12-15';
  const { user, location } = renderAudit(
    api,
    `${LOG}?actorId=mock-tenant-admin&resourceType=role&resourceId=role-1&action=role.update&${common}`,
  );
  await main().findByRole('group', { name: 'Eventos' });
  expect(nav().getAllByRole('link').map((link) => [link.textContent, link.getAttribute('aria-current')])).toEqual([
    ['Roles', 'true'],
    ['Asignaciones de rol', null],
  ]);

  await user.click(nav().getByRole('link', { name: 'Asignaciones de rol' }));
  expect(location.current).toMatchObject({
    pathname: LOG,
    search: `?actorId=mock-tenant-admin&resourceType=role-assignment&${common}`,
  });
  expect(nav().getByRole('link', { current: true })).toHaveTextContent('Asignaciones de rol');
  expect(nav().getByRole('link', { current: true })).toHaveFocus();
  expect(main().getByLabelText('Recurso (id)')).toHaveValue('');
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ actorId: 'mock-tenant-admin', resourceType: 'role-assignment', outcome: 'succeeded' }),
      expect.anything(),
    ),
  );
  expect(list.mock.lastCall![0]).not.toHaveProperty('resourceId');
  expect(list.mock.lastCall![0]).not.toHaveProperty('action');
});

it('asignaciones: el recurso es membresía/rol, con sus etiquetas', async () => {
  renderAudit(mockApi().api, `${LOG}?resourceType=role-assignment`);
  const [first, second] = rows(await findTable()).map((row) => cells(row).slice(2, 4));
  expect(first).toEqual([
    'Asignación de rolrole-assignment.create',
    'Asignación de rol mock-membership-supervisor/role-tenant-supervisor',
  ]);
  expect(second).toEqual([
    'Revocación de rol asignadorole-assignment.delete',
    'Asignación de rol mock-membership-new/role-tenant-payroll',
  ]);
});

it.each(['', '?resourceType=audit-export'])('no aparece con «%s»', async (search) => {
  renderAudit(mockApi().api, `${LOG}${search}`);
  await main().findByRole('form', { name: 'Filtros' });
  expect(screen.queryByRole('navigation', { name: 'Historial de roles' })).not.toBeInTheDocument();
});
