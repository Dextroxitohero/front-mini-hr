import { act, configure, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { createQueryWrapper, createTestQueryClient, renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider, type Session } from '@/shared/auth';
import { notify } from '@/shared/ui/toast';
import {
  RbacApiProvider,
  RolesPage,
  RolesTable,
  roleKeys,
  useDeleteRole,
  useUpdateRole,
  type AuthorizationContext,
  type RbacApi,
} from '..';
import { MOCK_TENANT_ROLES, createMockRbacApi, type MockRbacApiOptions } from '../mocks';
import { installSimulatedClock, setupUser } from './simulated-clock';

// Como en `role-form-helpers.tsx`: con el equipo cargado estos tests superaban los 5 s. Que los controles sean accesibles se comprueba
// una vez por control en «los controles son accesibles».
configure({ defaultHidden: true });

installSimulatedClock();

const ADMIN_ROLE = MOCK_TENANT_ROLES[0]!;
const PAYROLL_ROLE = MOCK_TENANT_ROLES[3]!;

function mockApi(options: Partial<MockRbacApiOptions> = {}) {
  const api = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, ...options });
  jest.spyOn(api, 'listRoles');
  jest.spyOn(api, 'updateRole');
  jest.spyOn(api, 'deleteRole');
  return api;
}

function withPermissions(api: RbacApi, scope: AuthorizationContext['scope'], permissions: string[]) {
  jest.spyOn(api, 'getEffectivePermissions').mockResolvedValue({
    userId: 'u-1',
    scope,
    tenantId: scope === 'platform' ? null : 'mock-tenant',
    companyIds: [],
    roles: [],
    permissions,
  });
  return api;
}

function renderPage(api: RbacApi, session: Session = MOCK_SESSIONS.tenantAdmin) {
  const notifyError = jest.fn();
  const queryClient = createTestQueryClient({ notifyError });
  return {
    user: setupUser(),
    notifyError,
    ...renderWithQueryClient(
      <SessionProvider initialSession={session}>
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

async function findRow(name: string) {
  const table = await screen.findByRole('table');
  const cell = await within(table).findByText(name);
  return cell.closest('tr')!;
}

async function openDeleteDialog(user: ReturnType<typeof setupUser>, roleName: string) {
  await user.click(await screen.findByRole('button', { name: `Eliminar rol ${roleName}` }));
  return screen.findByRole('alertdialog');
}

/** Hook dentro de QueryClient + sesión + adaptador RBAC. */
function renderRbacHook<Result>(hook: () => Result, api: RbacApi, queryClient: QueryClient = createTestQueryClient()) {
  const QueryWrapper = createQueryWrapper(queryClient);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryWrapper>
      <SessionProvider initialSession={MOCK_SESSIONS.tenantAdmin}>
        <RbacApiProvider api={api}>{children}</RbacApiProvider>
      </SessionProvider>
    </QueryWrapper>
  );
  return renderHook(hook, { wrapper });
}

let successSpy: jest.SpyInstance;
beforeEach(() => {
  successSpy = jest.spyOn(notify, 'success').mockImplementation(() => 'toast');
});
afterEach(() => {
  successSpy.mockRestore();
});

describe('RolesTable — acciones por fila (FE-05-007)', () => {
  describe('criterio 1: los roles de sistema no muestran acciones', () => {
    it('roles system sin Editar/Eliminar y con motivo accesible; roles custom con ambas acciones', async () => {
      renderPage(mockApi());

      const admin = await findRow('Administrador');
      // Única acción posible: ver su matriz de permisos en solo lectura (FE-05-003).
      expect(within(admin).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
        'Ver permisos del rol Administrador',
      ]);
      expect(admin).toHaveTextContent('Sin acciones: Los roles de sistema no se pueden editar ni eliminar.');
      const employee = await findRow('Empleado');
      expect(within(employee).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
        'Ver permisos del rol Empleado',
      ]);

      for (const name of ['Nómina', 'Supervisor de sede']) {
        const row = await findRow(name);
        expect(within(row).getByRole('button', { name: `Editar rol ${name}` })).toBeEnabled();
        expect(within(row).getByRole('button', { name: `Eliminar rol ${name}` })).toBeEnabled();
      }
      expect(screen.queryByRole('button', { name: /Editar rol Administrador|Eliminar rol Administrador/ })).not.toBeInTheDocument();
    });

    it('sin roles:update ni roles:delete no hay columna de acciones', async () => {
      renderPage(withPermissions(mockApi(), 'tenant', ['roles:read']));

      const table = await screen.findByRole('table');
      expect(within(table).queryByRole('columnheader', { name: 'Acciones' })).not.toBeInTheDocument();
      expect(within(table).queryByRole('button')).not.toBeInTheDocument();
    });

    it('solo roles:delete: muestra Eliminar pero no Editar', async () => {
      renderPage(withPermissions(mockApi(), 'tenant', ['roles:read', 'roles:delete']));

      const row = await findRow('Nómina');
      expect(within(row).getByRole('button', { name: 'Eliminar rol Nómina' })).toBeInTheDocument();
      expect(within(row).queryByRole('button', { name: 'Editar rol Nómina' })).not.toBeInTheDocument();
    });

    it('solo roles:update: muestra Editar pero no Eliminar', async () => {
      renderPage(withPermissions(mockApi(), 'tenant', ['roles:read', 'roles:update']));

      const row = await findRow('Nómina');
      expect(within(row).getByRole('button', { name: 'Editar rol Nómina' })).toBeInTheDocument();
      expect(within(row).queryByRole('button', { name: 'Eliminar rol Nómina' })).not.toBeInTheDocument();
    });

    it('plataforma: solo lectura aunque el contexto traiga claves de tenant (§11 no define platform-roles:update/delete)', async () => {
      const api = createMockRbacApi({ session: MOCK_SESSIONS.superadmin });
      withPermissions(api, 'platform', ['platform-roles:read', 'roles:update', 'roles:delete']);
      renderPage(api, MOCK_SESSIONS.superadmin);

      const table = await screen.findByRole('table');
      expect(table).toHaveTextContent('SuperAdmin');
      expect(within(table).queryByRole('columnheader', { name: 'Acciones' })).not.toBeInTheDocument();
      expect(within(table).queryByRole('button')).not.toBeInTheDocument();
    });
  });

  describe('criterio 3: intentar editar un rol de sistema no llama a la mutación', () => {
    it('Editar abre el formulario de FE-05-002 solo para roles custom; cancelar no llama a updateRole', async () => {
      const api = mockApi();
      const { user } = renderPage(api);

      expect(await findRow('Administrador')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Editar rol Administrador' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Editar rol Nómina' }));
      const panel = screen.getByRole('region', { name: 'Editar rol «Nómina»' });
      expect(within(panel).getByLabelText(/Nombre/)).toHaveValue('Nómina');
      await user.click(within(panel).getByRole('button', { name: 'Cancelar' }));
      expect(screen.queryByRole('region', { name: /Editar rol/ })).not.toBeInTheDocument();

      expect(api.updateRole).not.toHaveBeenCalled();
      expect(api.deleteRole).not.toHaveBeenCalled();
    });

    it('la tabla no entrega un rol de sistema al destino de edición aunque se fuerce', async () => {
      const onEditRole = jest.fn();
      const api = mockApi({ roles: [ADMIN_ROLE, PAYROLL_ROLE] });
      const { user } = (() => {
        const result = renderWithQueryClient(
          <SessionProvider initialSession={MOCK_SESSIONS.tenantAdmin}>
            <RbacApiProvider api={api}>
              <RolesTable canEdit canDelete onEditRole={onEditRole} />
            </RbacApiProvider>
          </SessionProvider>,
        );
        return { user: setupUser(), ...result };
      })();

      expect(await findRow('Administrador')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /^Editar rol/ })).toHaveLength(1);
      await user.click(screen.getByRole('button', { name: 'Editar rol Nómina' }));
      expect(onEditRole).toHaveBeenCalledTimes(1);
      expect(onEditRole).toHaveBeenCalledWith(expect.objectContaining({ id: PAYROLL_ROLE.id, type: 'custom' }));
      expect(api.updateRole).not.toHaveBeenCalled();
    });

    it.each([
      ['useUpdateRole', () => useUpdateRole(), { role: ADMIN_ROLE, input: { name: 'Hackeado' } }],
      ['useDeleteRole', () => useDeleteRole(), ADMIN_ROLE],
    ] as const)('%s con un rol system rechaza sin llamar al adaptador', async (_name, hook, variables) => {
      const api = mockApi();
      const { result } = renderRbacHook(() => hook(), api);

      await expect(
        act(() => (result.current.mutateAsync as (vars: unknown) => Promise<unknown>)(variables)),
      ).rejects.toMatchObject({ code: 'RBAC_SYSTEM_ROLE_IMMUTABLE', isClientError: true });
      expect(api.updateRole).not.toHaveBeenCalled();
      expect(api.deleteRole).not.toHaveBeenCalled();
    });
  });

  describe('eliminar con confirmación', () => {
    it('éxito: confirma, llama DELETE, invalida la lista y la fila desaparece', async () => {
      const api = mockApi();
      const { user, notifyError } = renderPage(api);

      const dialog = await openDeleteDialog(user, 'Nómina');
      expect(dialog).toHaveTextContent('¿Eliminar el rol «Nómina»?');
      expect(dialog).toHaveTextContent('Esta acción no se puede deshacer.');
      const listCalls = jest.mocked(api.listRoles).mock.calls.length;

      await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(api.deleteRole).toHaveBeenCalledWith(PAYROLL_ROLE.id);
      expect(jest.mocked(api.listRoles).mock.calls.length).toBeGreaterThan(listCalls);
      await waitFor(() => expect(screen.queryByText('Nómina')).not.toBeInTheDocument());
      expect(successSpy).toHaveBeenCalledWith('Rol eliminado', '«Nómina» se eliminó.');
      expect(notifyError).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('cancelar no llama a la mutación', async () => {
      const api = mockApi();
      const { user } = renderPage(api);

      const dialog = await openDeleteDialog(user, 'Nómina');
      await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(api.deleteRole).not.toHaveBeenCalled();
      expect(await findRow('Nómina')).toBeInTheDocument();
    });

    it('criterio 2: si el servidor responde RBAC_SYSTEM_ROLE_IMMUTABLE muestra error seguro y no cambia el estado local', async () => {
      // El servidor es la autoridad: aunque la UI crea que el rol es custom (dato desactualizado), lo rechaza.
      const api = mockApi({
        failures: { deleteRole: { status: 422, code: 'RBAC_SYSTEM_ROLE_IMMUTABLE', requestId: 'req-immutable-422' } },
      });
      const { user, notifyError, queryClient } = renderPage(api);

      await findRow('Nómina');
      const cachedBefore = queryClient.getQueryData(roleKeys.list({ sort: 'name' }));
      const rowsBefore = within(screen.getByRole('table')).getAllByRole('row').length;
      const listCalls = jest.mocked(api.listRoles).mock.calls.length;

      const dialog = await openDeleteDialog(user, 'Nómina');
      await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('No se pudo eliminar «Nómina»');
      expect(alert).toHaveTextContent('Los roles de sistema no se pueden modificar.');
      expect(within(alert).getByText('req-immutable-422')).toBeInTheDocument();
      expect(notifyError).toHaveBeenCalledWith('No se pudo eliminar el rol', {
        description: 'Los roles de sistema no se pueden modificar.',
        requestId: 'req-immutable-422',
      });

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(api.deleteRole).toHaveBeenCalledTimes(1);
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(rowsBefore);
      expect(await findRow('Nómina')).toBeInTheDocument();
      expect(jest.mocked(api.listRoles).mock.calls.length).toBe(listCalls);
      expect(queryClient.getQueryData(roleKeys.list({ sort: 'name' }))).toBe(cachedBefore);
      expect(successSpy).not.toHaveBeenCalled();
    });

    it.each([
      ['RBAC_ROLE_IN_USE', 'Supervisor de sede', {}, 'El rol tiene asignaciones activas.'],
      [
        'RBAC_LAST_ADMIN',
        'Nómina',
        { failures: { deleteRole: { status: 409, code: 'RBAC_LAST_ADMIN', requestId: 'req-last-admin' } } },
        'No se puede quitar el último administrador activo.',
      ],
      [
        'FORBIDDEN',
        'Nómina',
        { failures: { deleteRole: { status: 403, code: 'FORBIDDEN', requestId: 'req-forbidden' } } },
        'No tienes permiso para realizar esta acción.',
      ],
      [
        'NOT_FOUND',
        'Nómina',
        { failures: { deleteRole: { status: 404, code: 'NOT_FOUND', requestId: 'req-not-found' } } },
        'No encontramos lo que buscas.',
      ],
    ] as const)('%s: error seguro con folio y la fila se conserva', async (_code, roleName, options, message) => {
      const api = mockApi(options as Partial<MockRbacApiOptions>);
      const { user, notifyError } = renderPage(api);

      const dialog = await openDeleteDialog(user, roleName);
      await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(`No se pudo eliminar «${roleName}»`);
      expect(alert).toHaveTextContent(message);
      expect(alert).toHaveTextContent('Folio de soporte:');
      expect(notifyError).toHaveBeenCalledWith('No se pudo eliminar el rol', expect.objectContaining({ description: message }));
      expect(await findRow(roleName)).toBeInTheDocument();
    });

    describe('foco al cerrar el diálogo (FE-05-004-FIX)', () => {
      const dialogClosed = () => waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

      it.each(['Cancelar', 'Escape'])('%s lo devuelve al botón que lo abrió', async (how) => {
        const { user } = renderPage(mockApi());
        const dialog = await openDeleteDialog(user, 'Nómina');
        if (how === 'Escape') {
          await user.keyboard('{Escape}');
        } else {
          await user.click(within(dialog).getByRole('button', { name: how }));
        }

        await dialogClosed();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Eliminar rol Nómina' })).toHaveFocus());
      });

      it('error del servidor: vuelve al botón que lo abrió', async () => {
        const { user } = renderPage(mockApi());
        const dialog = await openDeleteDialog(user, 'Supervisor de sede');
        await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('El rol tiene asignaciones activas.');
        await dialogClosed();
        await waitFor(() => expect(screen.getByRole('button', { name: 'Eliminar rol Supervisor de sede' })).toHaveFocus());
      });

      it('éxito: pasa a la lista de roles, también si queda vacía', async () => {
        const { user } = renderPage(mockApi({ roles: [PAYROLL_ROLE] }));
        const dialog = await openDeleteDialog(user, 'Nómina');
        await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));

        await dialogClosed();
        await waitFor(() => expect(screen.getByRole('group', { name: 'Lista de roles' })).toHaveFocus());
        expect(screen.getByText('No hay roles para mostrar')).toBeInTheDocument();
      });
    });

    it('un nuevo intento limpia el error anterior al tener éxito', async () => {
      const api = mockApi();
      const { user } = renderPage(api);

      let dialog = await openDeleteDialog(user, 'Supervisor de sede');
      await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo eliminar «Supervisor de sede»');
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

      dialog = await openDeleteDialog(user, 'Nómina');
      await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
      await waitFor(() => expect(screen.queryByText('Nómina')).not.toBeInTheDocument());
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});

describe('useUpdateRole (punto de extensión de FE-05-002)', () => {
  it('rol custom: llama PATCH e invalida la lista y el detalle', async () => {
    const api = mockApi();
    const queryClient = createTestQueryClient();
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    const { result } = renderRbacHook(() => useUpdateRole(), api, queryClient);

    let updated: unknown;
    await act(async () => {
      updated = await result.current.mutateAsync({ role: PAYROLL_ROLE, input: { name: 'Nómina central' } });
    });
    expect(updated).toMatchObject({ name: 'Nómina central' });
    expect(api.updateRole).toHaveBeenCalledWith(PAYROLL_ROLE.id, { name: 'Nómina central' });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: roleKeys.lists() });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: roleKeys.detail(PAYROLL_ROLE.id) });
  });
});

/** `hidden: false` no encuentra nada dentro de un `aria-hidden`; el resto del archivo consulta con `hidden: true` y no lo vería. */
describe('los controles son accesibles', () => {
  const STRICT = { hidden: false } as const;

  it('la tabla y las acciones de una fila', async () => {
    renderPage(mockApi());
    await findRow('Nómina');
    const table = within(screen.getByRole('table', STRICT));
    expect(table.getByRole('button', { name: 'Editar rol Nómina', ...STRICT })).toBeEnabled();
    expect(table.getByRole('button', { name: 'Eliminar rol Nómina', ...STRICT })).toBeEnabled();
  });

  it('el diálogo de eliminar, sus botones y el error, con la página de nuevo accesible al cerrarlo', async () => {
    const { user } = renderPage(mockApi());
    await openDeleteDialog(user, 'Supervisor de sede');
    const dialog = within(screen.getByRole('alertdialog', STRICT));
    expect(dialog.getByRole('button', { name: 'Cancelar', ...STRICT })).toBeEnabled();
    await user.click(dialog.getByRole('button', { name: 'Eliminar', ...STRICT }));
    expect(await screen.findByRole('alert', STRICT)).toHaveTextContent('No se pudo eliminar «Supervisor de sede»');
    expect(screen.getByRole('table', STRICT)).toBeInTheDocument();
  });
});
