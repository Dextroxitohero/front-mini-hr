import { screen, waitFor, within } from '@testing-library/react';
import { MOCK_SESSIONS } from '@/shared/auth';
import { notify } from '@/shared/ui/toast';
import { roleKeys } from '..';
import { MOCK_TENANT_ROLES, createMockRbacApi } from '../mocks';
import { descriptionInput, fill, mockApi, nameInput, openEdit, renderPage } from './role-form-helpers';

const PAYROLL_ROLE = MOCK_TENANT_ROLES[3]!;

let successSpy: jest.SpyInstance;
beforeEach(() => {
  successSpy = jest.spyOn(notify, 'success').mockImplementation(() => 'toast');
});
afterEach(() => {
  successSpy.mockRestore();
});

describe('Formulario de rol de tenant (FE-05-002): edición', () => {
  describe('editar (PATCH)', () => {
    it('envía solo los campos cambiados, invalida lista y detalle, y actualiza la fila', async () => {
      const api = mockApi();
      const { user, queryClient } = renderPage(api);
      const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
      const form = await openEdit(user, 'Nómina');

      expect(descriptionInput(form)).toHaveValue('');
      fill(nameInput(form), 'Nómina central');
      await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() => expect(screen.queryByRole('region', { name: /Editar rol/ })).not.toBeInTheDocument());
      expect(api.updateRole).toHaveBeenCalledWith(PAYROLL_ROLE.id, { name: 'Nómina central' });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: roleKeys.lists() });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: roleKeys.detail(PAYROLL_ROLE.id) });
      expect(await within(screen.getByRole('table')).findByText('Nómina central')).toBeInTheDocument();
      expect(successSpy).toHaveBeenCalledWith('Rol actualizado', '«Nómina central» se guardó.');
    });

    it('sin cambios no envía PATCH y cierra', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const form = await openEdit(user, 'Supervisor de sede');

      await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() => expect(screen.queryByRole('region', { name: /Editar rol/ })).not.toBeInTheDocument());
      expect(api.updateRole).not.toHaveBeenCalled();
    });

    it('CONFLICT del PATCH en el campo nombre; la fila no cambia', async () => {
      const api = mockApi();
      const { user, notifyError } = renderPage(api);
      const form = await openEdit(user, 'Nómina');

      fill(nameInput(form), 'Supervisor de sede');
      await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() => expect(nameInput(form)).toHaveAccessibleDescription('Entre 1 y 80 caracteres. Ya existe un rol con ese nombre.'));
      expect(api.updateRole).toHaveBeenCalledTimes(1);
      expect(within(screen.getByRole('table')).getByText('Nómina')).toBeInTheDocument();
      expect(notifyError).not.toHaveBeenCalled();
    });

    it('VALIDATION_FAILED del PATCH en el campo descripción', async () => {
      const api = mockApi({
        failures: { updateRole: { status: 400, code: 'VALIDATION_FAILED', details: [{ field: 'description', issue: 'too_long' }] } },
      });
      const { user } = renderPage(api);
      const form = await openEdit(user, 'Nómina');

      fill(descriptionInput(form), 'Pagos');
      await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() => expect(descriptionInput(form)).toHaveAttribute('aria-invalid', 'true'));
      expect(api.updateRole).toHaveBeenCalledWith(PAYROLL_ROLE.id, { description: 'Pagos' });
      expect(descriptionInput(form)).toHaveFocus();
    });

    it.each([
      ['RBAC_SYSTEM_ROLE_IMMUTABLE', 422, 'Los roles de sistema no se pueden modificar.'],
      ['NOT_FOUND', 404, 'No encontramos lo que buscas.'],
      ['FORBIDDEN', 403, 'No tienes permiso para realizar esta acción.'],
    ] as const)('PATCH %s → error general con folio, sin cambios locales', async (code, status, message) => {
      const api = mockApi({ failures: { updateRole: { status, code, requestId: `req-${code}` } } });
      const { user, queryClient, notifyError } = renderPage(api);
      await screen.findByRole('table');
      const cachedBefore = queryClient.getQueryData(roleKeys.list({ sort: 'name' }));
      const form = await openEdit(user, 'Nómina');

      fill(nameInput(form), 'Nómina 2');
      await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));

      const alert = await within(form).findByRole('alert');
      expect(alert).toHaveTextContent('No se pudo guardar el rol');
      expect(alert).toHaveTextContent(message);
      expect(within(alert).getByText(`req-${code}`)).toBeInTheDocument();
      expect(queryClient.getQueryData(roleKeys.list({ sort: 'name' }))).toBe(cachedBefore);
      expect(within(screen.getByRole('table')).getByText('Nómina')).toBeInTheDocument();
      expect(notifyError).not.toHaveBeenCalled();
      expect(successSpy).not.toHaveBeenCalled();
    });

    it('un nuevo envío limpia el error general anterior', async () => {
      const api = mockApi();
      jest.mocked(api.updateRole).mockRejectedValueOnce(
        // Primer intento: rol de otro tenant (404) simulado por el servidor.
        await createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin }).updateRole('role-other-tenant-auditor', {}).catch((error: unknown) => error),
      );
      const { user } = renderPage(api);
      const form = await openEdit(user, 'Nómina');

      fill(nameInput(form), 'Nómina 2');
      await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
      expect(await within(form).findByRole('alert')).toHaveTextContent('No encontramos lo que buscas.');

      await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
      await waitFor(() => expect(screen.queryByRole('region', { name: /Editar rol/ })).not.toBeInTheDocument());
      expect(await within(screen.getByRole('table')).findByText('Nómina 2')).toBeInTheDocument();
    });
  });
});
