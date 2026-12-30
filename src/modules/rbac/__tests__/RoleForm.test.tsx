import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { createTestQueryClient, renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider, useSession, type Session } from '@/shared/auth';
import { notify } from '@/shared/ui/toast';
import { RbacApiProvider, RoleForm, RolesPage, roleKeys, type AuthorizationContext, type RbacApi } from '..';
import { MOCK_OTHER_TENANT_ID, MOCK_TENANT_ID, MOCK_TENANT_ROLES, createMockRbacApi, type MockRbacApiOptions } from '../mocks';

const ADMIN_ROLE = MOCK_TENANT_ROLES[0]!;
const PAYROLL_ROLE = MOCK_TENANT_ROLES[3]!;

function mockApi(options: Partial<MockRbacApiOptions> = {}) {
  const api = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, ...options });
  jest.spyOn(api, 'listRoles');
  jest.spyOn(api, 'createRole');
  jest.spyOn(api, 'updateRole');
  return api;
}

function withPermissions(api: RbacApi, scope: AuthorizationContext['scope'], permissions: string[]) {
  jest.spyOn(api, 'getEffectivePermissions').mockResolvedValue({
    userId: 'u-1',
    scope,
    tenantId: scope === 'platform' ? null : MOCK_TENANT_ID,
    companyIds: [],
    roles: [],
    permissions,
  });
  return api;
}

const OTHER_TENANT_SESSION: Session = { ...MOCK_SESSIONS.tenantAdmin, userId: 'otro-admin', tenantId: MOCK_OTHER_TENANT_ID };

/** Simula el cambio de identidad (otro usuario/tenant) sin desmontar la página. */
function SessionSwitcher() {
  const { signIn } = useSession();
  return (
    <button type="button" onClick={() => signIn(OTHER_TENANT_SESSION)}>
      Cambiar de tenant
    </button>
  );
}

function renderPage(api: RbacApi, session: Session = MOCK_SESSIONS.tenantAdmin) {
  const notifyError = jest.fn();
  const queryClient = createTestQueryClient({ notifyError });
  return {
    user: userEvent.setup(),
    notifyError,
    ...renderWithQueryClient(
      <SessionProvider initialSession={session}>
        <SessionSwitcher />
        <RbacApiProvider api={api}>
          <MemoryRouter>
            <RolesPage />
          </MemoryRouter>
        </RbacApiProvider>
      </SessionProvider>,
      { queryClient },
    ),
  };
}

async function openCreate(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Nuevo rol' }));
  return screen.getByRole('region', { name: 'Nuevo rol' });
}

async function openEdit(user: ReturnType<typeof userEvent.setup>, roleName: string) {
  await user.click(await screen.findByRole('button', { name: `Editar rol ${roleName}` }));
  return screen.getByRole('region', { name: `Editar rol «${roleName}»` });
}

const nameInput = (form: HTMLElement) => within(form).getByLabelText(/Nombre/);
const descriptionInput = (form: HTMLElement) => within(form).getByLabelText('Descripción');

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
      await user.type(descriptionInput(form), 'Hola');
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
        // Pegado, no tecleado: 81 pulsaciones rozan el timeout de Jest con la máquina cargada.
        await user.click(nameInput(form));
        await user.paste(name);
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

      await user.type(nameInput(form), 'Ventas');
      await user.click(descriptionInput(form));
      await user.paste('d'.repeat(501));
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

      await user.type(nameInput(form), '  Reclutamiento  ');
      await user.type(descriptionInput(form), 'Gestiona vacantes');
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

      await user.type(nameInput(form), 'Ventas');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      await waitFor(() => expect(api.createRole).toHaveBeenCalledWith({ name: 'Ventas' }));
    });

    it('mientras guarda deshabilita el envío (sin doble POST)', async () => {
      const api = mockApi({ latencyMs: 50 });
      const { user } = renderPage(api);
      const form = await openCreate(user);

      await user.type(nameInput(form), 'Ventas');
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

      await user.type(nameInput(region), 'Ventas');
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

      await user.type(nameInput(form), 'Ventas');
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

      await user.type(nameInput(form), 'administrador');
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

      await user.type(nameInput(form), 'Ventas');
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

      await user.type(nameInput(form), 'Ventas');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      const alert = await within(form).findByRole('alert');
      expect(alert).toHaveTextContent('No se pudo crear el rol');
      expect(alert).toHaveTextContent('No puedes otorgar permisos o roles que no posees.');
      expect(within(alert).getByText('req-escalation')).toBeInTheDocument();
      expect(nameInput(form)).not.toHaveAttribute('aria-invalid');
    });
  });

  describe('editar (PATCH)', () => {
    it('envía solo los campos cambiados, invalida lista y detalle, y actualiza la fila', async () => {
      const api = mockApi();
      const { user, queryClient } = renderPage(api);
      const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
      const form = await openEdit(user, 'Nómina');

      expect(descriptionInput(form)).toHaveValue('');
      await user.clear(nameInput(form));
      await user.type(nameInput(form), 'Nómina central');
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

      expect(screen.queryByRole('region', { name: /Editar rol/ })).not.toBeInTheDocument();
      expect(api.updateRole).not.toHaveBeenCalled();
    });

    it('CONFLICT del PATCH en el campo nombre; la fila no cambia', async () => {
      const api = mockApi();
      const { user, notifyError } = renderPage(api);
      const form = await openEdit(user, 'Nómina');

      await user.clear(nameInput(form));
      await user.type(nameInput(form), 'Supervisor de sede');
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

      await user.type(descriptionInput(form), 'Pagos');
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

      await user.type(nameInput(form), ' 2');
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

      await user.type(nameInput(form), ' 2');
      await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
      expect(await within(form).findByRole('alert')).toHaveTextContent('No encontramos lo que buscas.');

      await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
      await waitFor(() => expect(screen.queryByRole('region', { name: /Editar rol/ })).not.toBeInTheDocument());
      expect(await within(screen.getByRole('table')).findByText('Nómina 2')).toBeInTheDocument();
    });
  });

  describe('criterio 3: sin permiso el formulario no está disponible', () => {
    it('sin roles:create no hay "Nuevo rol"; con roles:update sí se puede editar', async () => {
      renderPage(withPermissions(mockApi(), 'tenant', ['roles:read', 'roles:update']));

      expect(await screen.findByRole('button', { name: 'Editar rol Nómina' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Nuevo rol' })).not.toBeInTheDocument();
    });

    it('sin roles:update no hay edición; con roles:create sí se puede crear', async () => {
      renderPage(withPermissions(mockApi(), 'tenant', ['roles:read', 'roles:create']));

      expect(await screen.findByRole('button', { name: 'Nuevo rol' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Editar rol/ })).not.toBeInTheDocument();
    });

    it('sin roles:read no hay formulario aunque tenga roles:create/update', async () => {
      renderPage(withPermissions(mockApi(), 'tenant', ['roles:create', 'roles:update']));

      expect(await screen.findByText('No tienes permiso para ver los roles.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Nuevo rol' })).not.toBeInTheDocument();
      expect(screen.queryByRole('form')).not.toBeInTheDocument();
    });

    it('plataforma: §11 no define platform-roles:create/update → sin formulario aunque el contexto traiga claves de tenant', async () => {
      const api = createMockRbacApi({ session: MOCK_SESSIONS.superadmin });
      withPermissions(api, 'platform', ['platform-roles:read', 'roles:create', 'roles:update']);
      renderPage(api, MOCK_SESSIONS.superadmin);

      expect(await screen.findByRole('table')).toHaveTextContent('SuperAdmin');
      expect(screen.queryByRole('button', { name: 'Nuevo rol' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Editar rol/ })).not.toBeInTheDocument();
    });

    it('si pierde roles:create con el formulario abierto, el formulario desaparece', async () => {
      const api = mockApi();
      const { user, queryClient } = renderPage(api);
      await openCreate(user);

      withPermissions(api, 'tenant', ['roles:read']);
      await act(() => queryClient.invalidateQueries({ queryKey: ['rbac-permissions', 'effective'] }));

      await waitFor(() => expect(screen.queryByRole('region', { name: 'Nuevo rol' })).not.toBeInTheDocument());
      expect(screen.queryByRole('button', { name: 'Nuevo rol' })).not.toBeInTheDocument();
    });
  });

  describe('aislamiento de sesión, tenant y roles de sistema', () => {
    it('al cambiar de identidad (otro tenant) el formulario abierto se descarta', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const form = await openEdit(user, 'Nómina');
      await user.type(nameInput(form), ' borrador');

      await user.click(screen.getByRole('button', { name: 'Cambiar de tenant' }));

      await waitFor(() => expect(screen.queryByRole('region', { name: /Editar rol/ })).not.toBeInTheDocument());
      expect(api.updateRole).not.toHaveBeenCalled();
    });

    it('RoleForm no se renderiza para un rol system ni llama a la mutación', () => {
      const api = mockApi();
      const { container } = renderWithQueryClient(
        <SessionProvider initialSession={MOCK_SESSIONS.tenantAdmin}>
          <RbacApiProvider api={api}>
            <RoleForm role={ADMIN_ROLE} onCancel={jest.fn()} />
          </RbacApiProvider>
        </SessionProvider>,
      );
      expect(container).toBeEmptyDOMElement();
      expect(api.updateRole).not.toHaveBeenCalled();
    });

    it('el rol creado pertenece al tenant de la sesión (lo decide el servidor)', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const form = await openCreate(user);

      await user.type(nameInput(form), 'Ventas');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      await waitFor(() => expect(api.createRole).toHaveBeenCalled());
      await expect(jest.mocked(api.createRole).mock.results[0]!.value).resolves.toMatchObject({ tenantId: MOCK_TENANT_ID });
    });
  });
});
