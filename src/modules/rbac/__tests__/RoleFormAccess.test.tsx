import { act, screen, waitFor, within } from '@testing-library/react';
import { renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider } from '@/shared/auth';
import { RbacApiProvider, RoleForm } from '..';
import { MOCK_TENANT_ID, MOCK_TENANT_ROLES, createMockRbacApi } from '../mocks';
import { fill, mockApi, nameInput, openCreate, openEdit, renderPage, withPermissions } from './role-form-helpers';

const ADMIN_ROLE = MOCK_TENANT_ROLES[0]!;

describe('Formulario de rol de tenant (FE-05-002): permisos y aislamiento', () => {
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
      fill(nameInput(form), 'Nómina borrador');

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

      fill(nameInput(form), 'Ventas');
      await user.click(within(form).getByRole('button', { name: 'Crear rol' }));

      await waitFor(() => expect(api.createRole).toHaveBeenCalled());
      await expect(jest.mocked(api.createRole).mock.results[0]!.value).resolves.toMatchObject({ tenantId: MOCK_TENANT_ID });
    });
  });
});
