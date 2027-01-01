import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { notify } from '@/shared/ui/toast';
import { roleKeys } from '..';
import { descriptionInput, fill, mockApi, nameInput, openCreate, renderPage } from './role-form-helpers';

let successSpy: jest.SpyInstance;
beforeEach(() => {
  successSpy = jest.spyOn(notify, 'success').mockImplementation(() => 'toast');
});
afterEach(() => {
  successSpy.mockRestore();
});

describe('Formulario de rol de tenant (FE-05-002)', () => {
  describe('criterio 1 y 4: validación de cliente con FormField', () => {
    it('campos accesibles: nombre obligatorio y descripción opcional con contador', async () => {
      const { user } = renderPage(mockApi());
      const form = await openCreate(user);

      expect(nameInput(form)).toHaveAttribute('aria-required', 'true');
      expect(nameInput(form)).toHaveAccessibleDescription('Entre 1 y 80 caracteres.');
      expect(descriptionInput(form)).not.toHaveAttribute('aria-required');
      expect(descriptionInput(form)).toHaveAccessibleDescription('Opcional. 0/500 caracteres.');
      fill(descriptionInput(form), 'Hola');
      expect(descriptionInput(form)).toHaveAccessibleDescription('Opcional. 4/500 caracteres.');
    });

    it.each([
      ['vacío', '', 'El nombre es obligatorio y no puede contener solo espacios.'],
      ['solo espacios', '     ', 'El nombre es obligatorio y no puede contener solo espacios.'],
      ['de 81 caracteres', 'a'.repeat(81), 'El nombre no puede superar 80 caracteres.'],
    ])('nombre %s: error en el campo, foco en él y sin petición', async (_case, name, message) => {
      const api = mockApi();
      const { user } = renderPage(api);
      const form = await openCreate(user);

      if (name) {
        fill(nameInput(form), name);
      }
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      expect(nameInput(form)).toHaveAttribute('aria-invalid', 'true');
      expect(nameInput(form)).toHaveAccessibleDescription(`Entre 1 y 80 caracteres. ${message}`);
      expect(nameInput(form)).toHaveFocus();
      expect(api.createRole).not.toHaveBeenCalled();
    });

    it('descripción de 501 caracteres: error en su campo y sin petición', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const form = await openCreate(user);

      fill(nameInput(form), 'Ventas');
      fill(descriptionInput(form), 'd'.repeat(501));
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      expect(descriptionInput(form)).toHaveAttribute('aria-invalid', 'true');
      expect(within(form).getByText('La descripción no puede superar 500 caracteres.')).toBeInTheDocument();
      expect(descriptionInput(form)).toHaveFocus();
      expect(nameInput(form)).not.toHaveAttribute('aria-invalid');
      expect(api.createRole).not.toHaveBeenCalled();
    });

    it('al corregir el campo se limpia su error', async () => {
      const { user } = renderPage(mockApi());
      const form = await openCreate(user);

      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));
      expect(nameInput(form)).toHaveAttribute('aria-invalid', 'true');
      await user.type(nameInput(form), 'V');
      expect(nameInput(form)).not.toHaveAttribute('aria-invalid');
    });
  });

  describe('crear: éxito invalida la lista', () => {
    it('POST con nombre recortado y descripción; invalida la lista, aparece la fila y se cierra', async () => {
      const api = mockApi();
      const { user, notifyError, queryClient } = renderPage(api);
      const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
      await screen.findByRole('table');
      const listCalls = jest.mocked(api.listRoles).mock.calls.length;
      const form = await openCreate(user);

      fill(nameInput(form), '  Reclutamiento  ');
      fill(descriptionInput(form), 'Gestiona vacantes');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      await waitFor(() => expect(screen.queryByRole('region', { name: 'Nuevo rol' })).not.toBeInTheDocument());
      expect(api.createRole).toHaveBeenCalledWith({ name: 'Reclutamiento', description: 'Gestiona vacantes' });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: roleKeys.lists() });
      expect(jest.mocked(api.listRoles).mock.calls.length).toBeGreaterThan(listCalls);
      expect(await within(screen.getByRole('table')).findByText('Reclutamiento')).toBeInTheDocument();
      expect(successSpy).toHaveBeenCalledWith('Rol creado', '«Reclutamiento» se guardó.');
      expect(notifyError).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Nuevo rol' })).toBeInTheDocument();
    });

    it('descripción vacía se omite del cuerpo; nunca envía tenantId', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const form = await openCreate(user);

      fill(nameInput(form), 'Ventas');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      await waitFor(() => expect(api.createRole).toHaveBeenCalledWith({ name: 'Ventas' }));
    });

    it('mientras guarda deshabilita el envío (sin doble POST)', async () => {
      const api = mockApi({ latencyMs: 50 });
      const { user } = renderPage(api);
      const form = await openCreate(user);

      fill(nameInput(form), 'Ventas');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      const saving = within(form).getByRole('button', { name: 'Guardando…' });
      expect(saving).toBeDisabled();
      expect(within(form).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
      await user.click(saving);
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Nuevo rol' })).not.toBeInTheDocument());
      expect(api.createRole).toHaveBeenCalledTimes(1);
    });

    it('un segundo submit con el guardado en curso (p. ej. Enter) no duplica el POST', async () => {
      const api = mockApi({ latencyMs: 50 });
      const { user } = renderPage(api);
      const region = await openCreate(user);
      const form = within(region).getByRole('form');

      fill(nameInput(region), 'Ventas');
      await user.click(within(region).getByRole('button', { name: 'Crear rol' }));
      expect(within(region).getByRole('button', { name: 'Guardando…' })).toBeDisabled();
      fireEvent.submit(form);

      await waitFor(() => expect(screen.queryByRole('region', { name: 'Nuevo rol' })).not.toBeInTheDocument());
      expect(api.createRole).toHaveBeenCalledTimes(1);
    });

    it('cancelar cierra sin petición', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const form = await openCreate(user);

      fill(nameInput(form), 'Ventas');
      await user.click(within(form).getByRole('button', { name: 'Cancelar' }));

      expect(screen.queryByRole('region', { name: 'Nuevo rol' })).not.toBeInTheDocument();
      expect(api.createRole).not.toHaveBeenCalled();
    });
  });

  describe('criterio 2 y 4: errores de servidor por campo (POST)', () => {
    it('CONFLICT (nombre duplicado en el tenant) se muestra en el campo nombre; la lista no se invalida', async () => {
      const api = mockApi();
      const { user, notifyError, queryClient } = renderPage(api);
      await screen.findByRole('table');
      const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
      const form = await openCreate(user);

      fill(nameInput(form), 'administrador');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      await waitFor(() => expect(nameInput(form)).toHaveAttribute('aria-invalid', 'true'));
      expect(nameInput(form)).toHaveAccessibleDescription('Entre 1 y 80 caracteres. Ya existe un rol con ese nombre.');
      expect(nameInput(form)).toHaveFocus();
      expect(within(form).queryByRole('alert')).not.toBeInTheDocument();
      expect(invalidate).not.toHaveBeenCalled();
      expect(notifyError).not.toHaveBeenCalled();
      expect(successSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('region', { name: 'Nuevo rol' })).toBeInTheDocument();
    });

    it('VALIDATION_FAILED.details se mapean a cada campo (sin mostrar el texto del servidor)', async () => {
      const api = mockApi({
        failures: {
          createRole: {
            status: 400,
            code: 'VALIDATION_FAILED',
            message: 'texto interno del servidor',
            details: [
              { field: 'name', issue: 'too_long' },
              { field: 'description', issue: 'too_long' },
            ],
          },
        },
      });
      const { user, notifyError } = renderPage(api);
      const form = await openCreate(user);

      fill(nameInput(form), 'Ventas');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      expect(await within(form).findByText('El nombre no puede superar 80 caracteres.')).toBeInTheDocument();
      expect(within(form).getByText('La descripción no puede superar 500 caracteres.')).toBeInTheDocument();
      expect(descriptionInput(form)).toHaveAttribute('aria-invalid', 'true');
      expect(form).not.toHaveTextContent('texto interno del servidor');
      expect(notifyError).not.toHaveBeenCalled();
    });

    it('error sin campo (RBAC_PRIVILEGE_ESCALATION, 5xx) → error general seguro con folio', async () => {
      const api = mockApi({
        failures: { createRole: { status: 422, code: 'RBAC_PRIVILEGE_ESCALATION', requestId: 'req-escalation' } },
      });
      const { user } = renderPage(api);
      const form = await openCreate(user);

      fill(nameInput(form), 'Ventas');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      const alert = await within(form).findByRole('alert');
      expect(alert).toHaveTextContent('No se pudo crear el rol');
      expect(alert).toHaveTextContent('No puedes otorgar permisos o roles que no posees.');
      expect(within(alert).getByText('req-escalation')).toBeInTheDocument();
      expect(nameInput(form)).not.toHaveAttribute('aria-invalid');
    });
  });
});
