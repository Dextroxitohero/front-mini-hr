import { act, configure, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { createQueryWrapper, createTestQueryClient, renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider, useSession, type Session } from '@/shared/auth';
import { notify } from '@/shared/ui/toast';
import {
  RbacApiProvider,
  RolesPage,
  effectivePermissionsKey,
  roleKeys,
  useSetRolePermissions,
  type AuthorizationContext,
  type RbacApi,
} from '..';
import { RbacApiContext } from '../context/rbac-api-context';
import {
  MOCK_EFFECTIVE_PERMISSIONS,
  MOCK_OTHER_TENANT_ID,
  MOCK_TENANT_ID,
  MOCK_TENANT_ROLES,
  createMockError,
  createMockRbacApi,
  type MockRbacApiOptions,
} from '../mocks';
import { installSimulatedClock, setupUser } from './simulated-clock';

// Como en `role-form-helpers.tsx`: con el equipo cargado estos tests superaban los 5 s. Que los controles sean accesibles se comprueba
// una vez por control en «los controles son accesibles».
configure({ defaultHidden: true });

installSimulatedClock();

const ADMIN_ROLE = MOCK_TENANT_ROLES[0]!;
const SUPERVISOR_ROLE = MOCK_TENANT_ROLES[2]!;
const PAYROLL_ROLE = MOCK_TENANT_ROLES[3]!;
const ACTOR_PERMISSIONS = MOCK_EFFECTIVE_PERMISSIONS.tenant_admin;
const NOT_HELD = 'No posees este permiso: no puedes otorgarlo ni quitarlo.';

function mockApi(options: Partial<MockRbacApiOptions> = {}) {
  const api = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, ...options });
  jest.spyOn(api, 'listRoles');
  jest.spyOn(api, 'getRole');
  jest.spyOn(api, 'listPermissions');
  jest.spyOn(api, 'getEffectivePermissions');
  jest.spyOn(api, 'setRolePermissions');
  return api;
}

function withPermissions(api: RbacApi, scope: AuthorizationContext['scope'], permissions: readonly string[]) {
  jest.spyOn(api, 'getEffectivePermissions').mockResolvedValue({
    userId: 'u-1',
    scope,
    tenantId: scope === 'platform' ? null : MOCK_TENANT_ID,
    companyIds: [],
    roles: [],
    permissions: [...permissions],
  });
  return api;
}

function SessionSwitcher() {
  const { signIn } = useSession();
  const other: Session = { ...MOCK_SESSIONS.tenantAdmin, userId: 'otro-admin', tenantId: MOCK_OTHER_TENANT_ID };
  return (
    <button type="button" onClick={() => signIn(other)}>
      Cambiar de tenant
    </button>
  );
}

function renderPage(api: RbacApi, session: Session = MOCK_SESSIONS.tenantAdmin) {
  const notifyError = jest.fn();
  const queryClient = createTestQueryClient({ notifyError });
  return {
    user: setupUser(),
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

type User = ReturnType<typeof setupUser>;

async function openPanel(user: User, roleName: string, verb: 'Ver' | 'Editar' = 'Editar') {
  await user.click(await screen.findByRole('button', { name: `${verb} permisos del rol ${roleName}` }));
  return screen.getByRole('region', { name: `Permisos del rol «${roleName}»` });
}

async function openMatrix(user: User, roleName: string, verb: 'Ver' | 'Editar' = 'Editar') {
  const panel = await openPanel(user, roleName, verb);
  const table = await within(panel).findByRole('table', { name: `Permisos del rol «${roleName}» por recurso y acción` });
  return { panel, table };
}

/** Por su etiqueta: buscar por rol calcula el nombre accesible de las 14 casillas en cada llamada. */
const box = (container: HTMLElement, key: string) => within(container).getByLabelText(new RegExp(`\\(${key}\\)$`));
const saveButton = (panel: HTMLElement) => within(panel).getByRole('button', { name: 'Guardar permisos' });
const queryPanel = () => screen.queryByRole('region', { name: /^Permisos del rol/ });

let successSpy: jest.SpyInstance;
beforeEach(() => {
  successSpy = jest.spyOn(notify, 'success').mockImplementation(() => 'toast');
});

describe('Matriz de permisos de un rol (FE-05-003)', () => {
  describe('criterios 1 y 4: matriz recurso × acción accesible', () => {
    it('recursos como encabezados de fila, acciones como columnas y casillas etiquetadas', async () => {
      const { user } = renderPage(mockApi());
      const { panel, table } = await openMatrix(user, 'Supervisor de sede');

      expect(within(panel).getByRole('heading', { name: 'Permisos del rol «Supervisor de sede»' })).toHaveFocus();
      expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
        'Recurso',
        'Ver',
        'Crear',
        'Editar',
        'Eliminar',
        'Exportar',
        'Reintentar',
      ]);
      expect(within(table).getAllByRole('rowheader').map((header) => header.textContent)).toEqual([
        'roles',
        'permissions',
        'role-assignments',
        'audit',
        'notifications',
        'employees',
        'profile',
      ]);
      expect(within(table).getAllByRole('checkbox')).toHaveLength(14);
      expect(within(table).getByRole('checkbox', { name: 'Ver roles del tenant (roles:read)' })).toBeChecked();
      expect(box(table, 'employees:read')).toBeChecked();
      expect(box(table, 'roles:create')).not.toBeChecked();
      const permissionsRow = within(table).getByRole('rowheader', { name: 'permissions' }).closest('tr')!;
      expect(within(permissionsRow).getAllByText('No aplica')).toHaveLength(5);
    });
  });

  describe('criterio 2: edición con PUT', () => {
    it('envía el conjunto completo, invalida lista, detalle y permisos efectivos, y cierra', async () => {
      const api = mockApi();
      const { user, queryClient, notifyError } = renderPage(api);
      const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
      const { panel } = await openMatrix(user, 'Nómina');

      await user.click(box(panel, 'roles:read'));
      await user.click(box(panel, 'permissions:read'));
      expect(box(panel, 'roles:read')).toBeChecked();
      await user.click(saveButton(panel));

      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      expect(api.setRolePermissions).toHaveBeenCalledTimes(1);
      expect(api.setRolePermissions).toHaveBeenCalledWith(PAYROLL_ROLE.id, { permissionKeys: ['roles:read', 'permissions:read'] });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: roleKeys.lists() });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: roleKeys.detail(PAYROLL_ROLE.id) });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: effectivePermissionsKey });
      expect(successSpy).toHaveBeenCalledWith('Permisos actualizados', 'Los permisos de «Nómina» se guardaron.');
      expect(notifyError).not.toHaveBeenCalled();
    });

    it('tras guardar, la lista y la matriz muestran lo guardado', async () => {
      const { user } = renderPage(mockApi());
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      await user.click(box(panel, 'permissions:read'));
      await user.click(saveButton(panel));

      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      const row = screen.getByText('Nómina').closest('tr')!;
      await waitFor(() => expect(within(row).getByRole('cell', { name: '2' })).toBeInTheDocument());
      const reopened = await openMatrix(user, 'Nómina');
      expect(box(reopened.panel, 'roles:read')).toBeChecked();
    });

    it('sin cambios (también tras deshacerlos) no se envía nada', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');

      expect(saveButton(panel)).toBeDisabled();
      await user.click(box(panel, 'roles:read'));
      expect(saveButton(panel)).toBeEnabled();
      await user.click(box(panel, 'roles:read'));
      expect(saveButton(panel)).toBeDisabled();
      fireEvent.submit(within(panel).getByRole('form'));
      expect(api.setRolePermissions).not.toHaveBeenCalled();
    });

    it('«Historial» se oculta mientras hay cambios sin guardar y vuelve al deshacerlos', async () => {
      const { user } = renderPage(mockApi());
      const { panel } = await openMatrix(user, 'Nómina');
      const history = () => screen.queryByRole('link', { name: 'Historial' });

      expect(history()).toBeInTheDocument();
      await user.click(box(panel, 'roles:read'));
      expect(history()).not.toBeInTheDocument();
      await user.click(box(panel, 'roles:read'));
      expect(history()).toBeInTheDocument();
    });

    it('«Historial» vuelve al cancelar los cambios y reabrir', async () => {
      const { user } = renderPage(mockApi());
      const { panel } = await openMatrix(user, 'Nómina');
      const history = () => screen.queryByRole('link', { name: 'Historial' });

      await user.click(box(panel, 'roles:read'));
      expect(history()).not.toBeInTheDocument();
      await user.click(within(panel).getByRole('button', { name: 'Cancelar' }));
      await openMatrix(user, 'Nómina');
      expect(history()).toBeInTheDocument();
    });

    it('cancelar descarta los cambios sin petición', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      await user.click(within(panel).getByRole('button', { name: 'Cancelar' }));

      expect(queryPanel()).not.toBeInTheDocument();
      expect(api.setRolePermissions).not.toHaveBeenCalled();
      const reopened = await openMatrix(user, 'Nómina');
      expect(box(reopened.panel, 'roles:read')).not.toBeChecked();
    });

    it('un doble envío solo hace un PUT; mientras guarda todo queda deshabilitado', async () => {
      const api = mockApi({ latencyMs: 50 });
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      const form = within(panel).getByRole('form');
      act(() => {
        fireEvent.submit(form);
        fireEvent.submit(form);
      });

      expect(await within(panel).findByRole('button', { name: 'Guardando…' })).toBeDisabled();
      expect(box(panel, 'roles:create')).toBeDisabled();
      expect(within(panel).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      expect(api.setRolePermissions).toHaveBeenCalledTimes(1);
    });

    it('si el detalle se refresca con cambios ajenos, se aplican los del usuario sobre los vigentes', async () => {
      const api = mockApi();
      const { user, queryClient } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));

      await api.setRolePermissions(PAYROLL_ROLE.id, { permissionKeys: ['roles:delete'] });
      await act(() => queryClient.invalidateQueries({ queryKey: roleKeys.detail(PAYROLL_ROLE.id) }));
      await waitFor(() => expect(box(panel, 'roles:delete')).toBeChecked());
      expect(box(panel, 'roles:read')).toBeChecked();
      await user.click(saveButton(panel));

      await waitFor(() =>
        expect(api.setRolePermissions).toHaveBeenLastCalledWith(PAYROLL_ROLE.id, { permissionKeys: ['roles:delete', 'roles:read'] }),
      );
    });
  });

  describe('claves fuera del catálogo (§11.4, FE-05-003-FIX)', () => {
    const BLOCKED = 'Para guardar, quita antes los permisos fuera del catálogo.';
    const legacyApi = (permissionKeys: string[]) =>
      mockApi({ roles: [{ ...PAYROLL_ROLE, permissionKeys, permissionCount: permissionKeys.length }] });
    const outsideList = (panel: HTMLElement) => within(panel).getByRole('list', { name: 'Permisos fuera del catálogo' });
    const removeButton = (panel: HTMLElement, key: string) =>
      within(panel).getByRole('button', { name: `Quitar permiso fuera del catálogo ${key}` });

    it('las lista y no permite guardar mientras quede alguna, ni forzando el envío', async () => {
      const api = legacyApi(['legacy:read', 'legacy:write', 'employees:read']);
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');

      expect(within(outsideList(panel)).getAllByRole('listitem')).toHaveLength(2);
      expect(outsideList(panel)).toHaveTextContent('legacy:read');
      expect(saveButton(panel)).toBeDisabled();
      expect(saveButton(panel)).toHaveAccessibleDescription(BLOCKED);

      await user.click(box(panel, 'roles:read'));
      await user.click(removeButton(panel, 'legacy:read'));
      expect(within(outsideList(panel)).getAllByRole('listitem')).toHaveLength(1);
      expect(saveButton(panel)).toBeDisabled();
      expect(saveButton(panel)).toHaveAccessibleDescription(BLOCKED);
      fireEvent.submit(within(panel).getByRole('form'));
      expect(api.setRolePermissions).not.toHaveBeenCalled();
    });

    it('al quitarlas (aunque el actor no las posea) el PUT real se acepta sin ellas', async () => {
      const api = legacyApi(['legacy:read', 'employees:read']);
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      await user.click(removeButton(panel, 'legacy:read'));

      expect(within(panel).queryByRole('list', { name: 'Permisos fuera del catálogo' })).not.toBeInTheDocument();
      expect(within(panel).getByRole('status')).toHaveTextContent('Quitados del conjunto que se guardará: legacy:read.');
      expect(within(panel).getByRole('heading', { name: 'Permisos fuera del catálogo' })).toHaveFocus();
      expect(saveButton(panel)).toBeEnabled();
      expect(saveButton(panel)).not.toHaveAccessibleDescription();
      await user.click(saveButton(panel));

      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      expect(api.setRolePermissions).toHaveBeenCalledTimes(1);
      expect(api.setRolePermissions).toHaveBeenCalledWith(PAYROLL_ROLE.id, { permissionKeys: ['employees:read', 'roles:read'] });
      expect((await api.getRole(PAYROLL_ROLE.id)).permissionKeys).toEqual(['employees:read', 'roles:read']);
    });

    /** Guarda con una clave que el servidor ya no reconoce y espera su rechazo. */
    async function saveWithStaleCatalog() {
      // El catálogo en pantalla aún ofrece payroll:export; el servidor (mock real) ya no lo reconoce.
      const api = withPermissions(mockApi(), 'tenant', [...ACTOR_PERMISSIONS, 'payroll:export']);
      const current = await api.listPermissions();
      jest.mocked(api.listPermissions).mockResolvedValueOnce({
        items: [
          ...current.items,
          { key: 'payroll:export', resource: 'payroll', action: 'export', scope: 'tenant', description: 'Exportar nómina' },
        ],
      });
      const { user, notifyError } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      await user.click(box(panel, 'payroll:export'));
      await user.click(saveButton(panel));
      return { api, user, notifyError, panel, alert: await within(panel).findByRole('alert') };
    }

    it('catálogo desactualizado: el servidor responde RBAC_UNKNOWN_PERMISSION y la clave queda marcada', async () => {
      const { notifyError, panel, alert } = await saveWithStaleCatalog();
      expect(alert).toHaveTextContent('Hay permisos que no existen en el catálogo.');
      expect(alert).toHaveTextContent('Folio de soporte:');
      const item = within(outsideList(panel)).getByRole('listitem');
      expect(item).toHaveTextContent('payroll:export');
      expect(item).toHaveTextContent('Rechazado por el servidor');
      expect(saveButton(panel)).toBeDisabled();
      expect(saveButton(panel)).toHaveAccessibleDescription(BLOCKED);
      // El catálogo se refresca y la casilla obsoleta desaparece; el resto de cambios se conserva.
      await waitFor(() => expect(within(panel).queryByLabelText(/\(payroll:export\)$/)).not.toBeInTheDocument());
      expect(box(panel, 'roles:read')).toBeChecked();
      expect(notifyError).not.toHaveBeenCalled();
    });

    it('catálogo desactualizado: la clave rechazada se puede quitar y el resto se guarda', async () => {
      const { api, user, panel } = await saveWithStaleCatalog();
      await user.click(removeButton(panel, 'payroll:export'));
      await user.click(saveButton(panel));
      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      expect(api.setRolePermissions).toHaveBeenLastCalledWith(PAYROLL_ROLE.id, { permissionKeys: ['roles:read'] });
    });

    it('en solo lectura se listan sin acción para quitarlas', async () => {
      const api = withPermissions(legacyApi(['legacy:read']), 'tenant', ['roles:read', 'permissions:read']);
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina', 'Ver');
      expect(outsideList(panel)).toHaveTextContent('legacy:read');
      expect(within(panel).queryByRole('button', { name: /^Quitar/ })).not.toBeInTheDocument();
    });

    it('con el catálogo vacío también se listan y se pueden quitar', async () => {
      const api = legacyApi(['legacy:read']);
      jest.mocked(api.listPermissions).mockResolvedValue({ items: [] });
      const { user } = renderPage(api);
      const panel = await openPanel(user, 'Nómina');
      expect(await within(panel).findByText('No hay permisos en el catálogo')).toBeInTheDocument();
      await user.click(removeButton(panel, 'legacy:read'));
      expect(saveButton(panel)).toBeEnabled();
    });
  });

  describe('foco al cerrar el panel (FE-05-003-FIX)', () => {
    const opener = (roleName: string, verb: 'Ver' | 'Editar' = 'Editar') =>
      screen.getByRole('button', { name: `${verb} permisos del rol ${roleName}` });

    it('guardar lo devuelve al botón que abrió el panel', async () => {
      const { user } = renderPage(mockApi());
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      await user.click(saveButton(panel));
      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      expect(opener('Nómina')).toHaveFocus();
    });

    it.each([
      ['Cancelar', 'Nómina', 'Editar'],
      ['Cerrar', 'Administrador', 'Ver'],
    ] as const)('%s lo devuelve al botón que abrió el panel', async (action, roleName, verb) => {
      const { user } = renderPage(mockApi());
      const { panel } = await openMatrix(user, roleName, verb);
      await user.click(within(panel).getByRole('button', { name: action }));
      expect(queryPanel()).not.toBeInTheDocument();
      expect(opener(roleName, verb)).toHaveFocus();
    });

    it('si la fila ya no existe, va al título de la página', async () => {
      const api = mockApi();
      const { user, queryClient } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await api.deleteRole(PAYROLL_ROLE.id);
      await act(() => queryClient.invalidateQueries({ queryKey: roleKeys.lists() }));
      await waitFor(() => expect(screen.queryByRole('button', { name: /permisos del rol Nómina/ })).not.toBeInTheDocument());
      await user.click(within(panel).getByRole('button', { name: 'Cancelar' }));
      expect(screen.getByRole('heading', { level: 1, name: 'Roles' })).toHaveFocus();
    });

    it('si al guardar el actor pierde el acceso a los permisos, va al título de la página', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      withPermissions(api, 'tenant', ['roles:read']);
      await user.click(saveButton(panel));
      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      expect(screen.getByRole('heading', { level: 1, name: 'Roles' })).toHaveFocus();
    });

    it('abrir el formulario de edición desde el panel no devuelve el foco al botón de permisos', async () => {
      const { user } = renderPage(mockApi());
      await openMatrix(user, 'Nómina');
      await user.click(screen.getByRole('button', { name: 'Editar rol Nómina' }));
      expect(queryPanel()).not.toBeInTheDocument();
      expect(opener('Nómina')).not.toHaveFocus();
    });
  });

  describe('criterio 2: solo lectura', () => {
    function expectReadOnly(panel: HTMLElement) {
      for (const checkbox of within(panel).getAllByRole('checkbox')) {
        expect(checkbox).toBeDisabled();
      }
      expect(within(panel).queryByRole('button', { name: 'Guardar permisos' })).not.toBeInTheDocument();
      expect(panel).toHaveTextContent('Solo lectura.');
    }

    it('rol system: matriz visible con el motivo, sin edición', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Administrador', 'Ver');

      expectReadOnly(panel);
      expect(panel).toHaveTextContent('Los roles de sistema no se pueden editar ni eliminar.');
      expect(box(panel, 'roles:update')).toBeChecked();
      await user.click(box(panel, 'roles:update'));
      expect(api.setRolePermissions).not.toHaveBeenCalled();
      await user.click(within(panel).getByRole('button', { name: 'Cerrar' }));
      expect(queryPanel()).not.toBeInTheDocument();
    });

    it('si el detalle dice system aunque la lista dijera custom, no se edita', async () => {
      const api = mockApi();
      jest.mocked(api.getRole).mockResolvedValue({ ...PAYROLL_ROLE, type: 'system' });
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      expectReadOnly(panel);
    });

    it('rol custom sin roles:update: solo lectura', async () => {
      const { user } = renderPage(withPermissions(mockApi(), 'tenant', ['roles:read', 'permissions:read']));
      const { panel } = await openMatrix(user, 'Nómina', 'Ver');
      expectReadOnly(panel);
      expect(panel).toHaveTextContent('No tienes permiso para editar los permisos de este rol.');
    });

    it('plataforma: solo lectura aunque el contexto traiga roles:update (§11.4)', async () => {
      const api = createMockRbacApi({ session: MOCK_SESSIONS.superadmin });
      withPermissions(api, 'platform', ['platform-roles:read', 'platform-permissions:read', 'roles:update']);
      const { user } = renderPage(api, MOCK_SESSIONS.superadmin);
      const { panel } = await openMatrix(user, 'SuperAdmin', 'Ver');
      expectReadOnly(panel);
      expect(within(panel).getAllByRole('checkbox')).toHaveLength(5);
    });

    it('sin permissions:read no se ofrece la matriz ni se pide el catálogo', async () => {
      const api = withPermissions(mockApi(), 'tenant', ['roles:read', 'roles:update']);
      renderPage(api);
      await screen.findByText('Nómina');
      expect(screen.queryByRole('button', { name: /permisos del rol/ })).not.toBeInTheDocument();
      expect(api.listPermissions).not.toHaveBeenCalled();
    });

    it('useSetRolePermissions con un rol system rechaza sin llamar al adaptador', async () => {
      const api = mockApi();
      const QueryWrapper = createQueryWrapper(createTestQueryClient());
      const { result } = renderHook(() => useSetRolePermissions(), {
        wrapper: ({ children }) => (
          <QueryWrapper>
            <RbacApiContext.Provider value={api}>{children}</RbacApiContext.Provider>
          </QueryWrapper>
        ),
      });
      await expect(
        act(() => result.current.mutateAsync({ role: ADMIN_ROLE, permissionKeys: [] })),
      ).rejects.toMatchObject({ code: 'RBAC_SYSTEM_ROLE_IMMUTABLE', isClientError: true });
      expect(api.setRolePermissions).not.toHaveBeenCalled();
    });
  });

  describe('criterios 3 y 5: sin escalamiento de privilegios', () => {
    it('los permisos que el actor no posee salen deshabilitados con motivo y no se pueden otorgar', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const { panel, table } = await openMatrix(user, 'Nómina');

      for (const key of ['employees:read', 'profile:read']) {
        expect(box(table, key)).toBeDisabled();
        expect(box(table, key)).toHaveAccessibleDescription(NOT_HELD);
        await user.click(box(table, key));
        expect(box(table, key)).not.toBeChecked();
      }
      for (const key of ACTOR_PERMISSIONS) {
        expect(box(table, key)).toBeEnabled();
        expect(box(table, key)).not.toHaveAccessibleDescription(NOT_HELD);
      }
      expect(saveButton(panel)).toBeDisabled();
      expect(api.setRolePermissions).not.toHaveBeenCalled();
    });

    it('un permiso no poseído que el rol ya tenía se conserva al guardar (no se revoca en silencio)', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Supervisor de sede');

      expect(box(panel, 'employees:read')).toBeChecked();
      expect(box(panel, 'employees:read')).toBeDisabled();
      await user.click(box(panel, 'roles:read'));
      await user.click(saveButton(panel));

      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      expect(api.setRolePermissions).toHaveBeenCalledWith(SUPERVISOR_ROLE.id, { permissionKeys: ['employees:read'] });
    });

    it('permisos efectivos desactualizados: el servidor responde RBAC_PRIVILEGE_ESCALATION y se muestra de forma segura', async () => {
      // La UI cree que el actor posee employees:read; el servidor (derivado de la sesión) sabe que no.
      const api = withPermissions(mockApi(), 'tenant', [...ACTOR_PERMISSIONS, 'employees:read']);
      const { user, notifyError } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      const listCalls = jest.mocked(api.listRoles).mock.calls.length;
      await user.click(box(panel, 'employees:read'));

      // Tras el rechazo, los permisos efectivos se refrescan con los reales.
      withPermissions(api, 'tenant', ACTOR_PERMISSIONS);
      await user.click(saveButton(panel));

      const alert = await within(panel).findByRole('alert');
      expect(alert).toHaveTextContent('No se pudieron guardar los permisos');
      expect(alert).toHaveTextContent('No puedes otorgar permisos o roles que no posees.');
      expect(alert).toHaveTextContent('Folio de soporte:');
      expect(api.setRolePermissions).toHaveBeenCalledWith(PAYROLL_ROLE.id, { permissionKeys: ['employees:read'] });
      await waitFor(() => expect(box(panel, 'employees:read')).toBeDisabled());
      expect(box(panel, 'employees:read')).not.toBeChecked();
      expect(within(panel).getByRole('alert')).toBeInTheDocument();
      expect(jest.mocked(api.listRoles).mock.calls.length).toBe(listCalls);
      expect((await api.getRole(PAYROLL_ROLE.id)).permissionKeys).toEqual([]);
      expect(successSpy).not.toHaveBeenCalled();
      expect(notifyError).not.toHaveBeenCalled();
    });

    it.each([
      [422, 'RBAC_SYSTEM_ROLE_IMMUTABLE', 'Los roles de sistema no se pueden modificar.'],
      [422, 'RBAC_UNKNOWN_PERMISSION', 'Hay permisos que no existen en el catálogo.'],
      [403, 'FORBIDDEN', 'No tienes permiso para realizar esta acción.'],
      [404, 'NOT_FOUND', 'No encontramos lo que buscas.'],
    ] as const)('%i %s al guardar: error con folio, los cambios se conservan y se puede reintentar', async (status, code, message) => {
      const api = mockApi();
      jest.mocked(api.setRolePermissions).mockRejectedValueOnce(createMockError({ status, code, requestId: `req-${code}` }));
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      await user.click(saveButton(panel));

      const alert = await within(panel).findByRole('alert');
      expect(alert).toHaveTextContent(message);
      expect(within(alert).getByText(`req-${code}`)).toBeInTheDocument();
      expect(box(panel, 'roles:read')).toBeChecked();

      await user.click(saveButton(panel));
      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      expect(api.setRolePermissions).toHaveBeenCalledTimes(2);
    });
  });

  describe('estados de carga', () => {
    it('cargando: estado de carga y se puede cerrar', async () => {
      const { user } = renderPage(mockApi({ latencyMs: 30 }));
      const panel = await openPanel(user, 'Nómina');
      expect(within(panel).getByRole('status')).toHaveTextContent('Cargando permisos del rol…');
      expect(await within(panel).findByRole('table')).toBeInTheDocument();
    });

    it.each(['getRole', 'listPermissions'] as const)('error en %s: folio y reintento', async (operation) => {
      const api = mockApi();
      jest.mocked(api[operation]).mockRejectedValueOnce(createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-500' }));
      const { user } = renderPage(api);
      const panel = await openPanel(user, 'Nómina');

      const alert = await within(panel).findByRole('alert');
      expect(alert).toHaveTextContent('No pudimos cargar los permisos del rol');
      expect(within(alert).getByText('req-500')).toBeInTheDocument();
      await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
      expect(await within(panel).findByRole('table')).toBeInTheDocument();
    });

    it('403 al leer: acceso restringido', async () => {
      const { user } = renderPage(mockApi({ failures: { listPermissions: { status: 403, code: 'FORBIDDEN' } } }));
      const panel = await openPanel(user, 'Nómina');
      expect(await within(panel).findByText('No tienes permiso para ver los permisos de este rol.')).toBeInTheDocument();
    });

    it('detalle sin permissionKeys (respuesta no conforme): error genérico, nunca una matriz vacía editable', async () => {
      const api = mockApi();
      jest.mocked(api.getRole).mockResolvedValue({ ...PAYROLL_ROLE, permissionKeys: undefined });
      const { user } = renderPage(api);
      const panel = await openPanel(user, 'Nómina');
      expect(await within(panel).findByRole('alert')).not.toHaveTextContent('permissionKeys');
      expect(within(panel).queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('catálogo vacío', async () => {
      const api = mockApi();
      jest.mocked(api.listPermissions).mockResolvedValue({ items: [] });
      const { user } = renderPage(api);
      const panel = await openPanel(user, 'Nómina');
      expect(await within(panel).findByText('No hay permisos en el catálogo')).toBeInTheDocument();
      expect(within(panel).getByRole('button', { name: 'Cerrar' })).toBeInTheDocument();
    });
  });

  describe('aislamiento de sesión', () => {
    it('al cambiar de identidad la matriz con cambios sin guardar se descarta', async () => {
      const api = mockApi();
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      await user.click(screen.getByRole('button', { name: 'Cambiar de tenant' }));

      await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
      expect(api.setRolePermissions).not.toHaveBeenCalled();
    });

    it.each(['éxito', 'error'])('un guardado en vuelo (%s) se ignora si cambia la identidad', async (outcome) => {
      const api = mockApi();
      let settle = () => {};
      jest.mocked(api.setRolePermissions).mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            settle = () => (outcome === 'éxito' ? resolve(PAYROLL_ROLE) : reject(createMockError({ status: 403, code: 'FORBIDDEN' })));
          }),
      );
      const { user } = renderPage(api);
      const { panel } = await openMatrix(user, 'Nómina');
      await user.click(box(panel, 'roles:read'));
      await user.click(saveButton(panel));
      await user.click(screen.getByRole('button', { name: 'Cambiar de tenant' }));
      // Con el reloj simulado, TanStack Query no avisa del resultado hasta que avanza.
      await act(async () => {
        settle();
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(queryPanel()).not.toBeInTheDocument();
      expect(successSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});

/** `hidden: false` no encuentra nada dentro de un `aria-hidden`; el resto del archivo consulta con `hidden: true` y no lo vería. */
describe('los controles son accesibles', () => {
  const STRICT = { hidden: false } as const;

  it('abrir el panel, su matriz con cada casilla, el historial y los botones', async () => {
    const { user } = renderPage(mockApi());
    await user.click(await screen.findByRole('button', { name: 'Editar permisos del rol Nómina', ...STRICT }));
    const panel = within(screen.getByRole('region', { name: 'Permisos del rol «Nómina»', ...STRICT }));
    const table = await panel.findByRole('table', { name: 'Permisos del rol «Nómina» por recurso y acción', ...STRICT });
    const boxes = within(table).getAllByRole('checkbox', STRICT);
    expect(boxes).toHaveLength(14);
    boxes.forEach((checkbox) => expect(checkbox).toHaveAccessibleName(/^.+ \([a-z-]+:[a-z]+\)$/));
    expect(panel.getByRole('link', { name: 'Historial', ...STRICT })).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'Cancelar', ...STRICT })).toBeEnabled();
    expect(panel.getByRole('button', { name: 'Guardar permisos', ...STRICT })).toBeInTheDocument();
  });

  it('en solo lectura: abrir y cerrar', async () => {
    const { user } = renderPage(mockApi());
    await user.click(await screen.findByRole('button', { name: 'Ver permisos del rol Administrador', ...STRICT }));
    expect(screen.getByRole('button', { name: 'Cerrar', ...STRICT })).toBeEnabled();
  });

  it('los permisos fuera del catálogo y su botón', async () => {
    const { user } = renderPage(mockApi({ roles: [{ ...PAYROLL_ROLE, permissionKeys: ['legacy:read'], permissionCount: 1 }] }));
    const { panel } = await openMatrix(user, 'Nómina');
    const list = within(panel).getByRole('list', { name: 'Permisos fuera del catálogo', ...STRICT });
    expect(within(list).getByRole('button', { name: 'Quitar permiso fuera del catálogo legacy:read', ...STRICT })).toBeEnabled();
  });

  it('el error al guardar', async () => {
    const { user } = renderPage(mockApi({ failures: { setRolePermissions: { status: 403, code: 'FORBIDDEN' } } }));
    const { panel } = await openMatrix(user, 'Nómina');
    await user.click(box(panel, 'roles:read'));
    await user.click(saveButton(panel));
    expect(await within(panel).findByRole('alert', STRICT)).toHaveTextContent('No se pudieron guardar los permisos');
  });

  it('el error al cargar y «Reintentar»', async () => {
    const { user } = renderPage(mockApi({ failures: { getRole: { status: 500, code: 'INTERNAL_ERROR' } } }));
    const panel = await openPanel(user, 'Nómina');
    const alert = await within(panel).findByRole('alert', STRICT);
    expect(within(alert).getByRole('button', { name: 'Reintentar', ...STRICT })).toBeEnabled();
  });
});
