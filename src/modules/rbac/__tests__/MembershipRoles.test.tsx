import { act, configure, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { createQueryWrapper, createTestQueryClient, renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider, useSession, type Session } from '@/shared/auth';
import { notify } from '@/shared/ui/toast';
import {
  MembershipRolesPanel,
  RbacApiProvider,
  RolesPage,
  effectivePermissionsKey,
  listAssignableRoles,
  roleAssignmentKeys,
  useAssignRole,
  type AuthorizationContext,
  type RbacApi,
} from '..';
import { RbacApiContext } from '../context/rbac-api-context';
import {
  MOCK_EFFECTIVE_PERMISSIONS,
  MOCK_OTHER_TENANT_ID,
  MOCK_PLATFORM_ROLES,
  MOCK_ROLES,
  MOCK_ROLE_ASSIGNMENTS,
  MOCK_TENANT_ID,
  MOCK_TENANT_ROLES,
  createMockError,
  createMockRbacApi,
  listMockMemberships,
  type MockRbacApiOptions,
} from '../mocks';

// Como `FAST` en `helpers.tsx` de auditoría: con el equipo cargado estos tests superaban los 5 s.
// Que los controles sean accesibles se comprueba en «los controles son accesibles».
configure({ defaultHidden: true });

const PAYROLL_ROLE = MOCK_TENANT_ROLES[3]!;
const ADMIN_MEMBERSHIP = 'mock-membership-admin';
const NEW_MEMBERSHIP = 'mock-membership-new';
const LABEL = 'Nora Gil';
const ALL = MOCK_EFFECTIVE_PERMISSIONS.tenant_admin;

function mockApi(options: Partial<MockRbacApiOptions> = {}) {
  const api = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, ...options });
  for (const operation of ['listRoles', 'getRole', 'listRoleAssignments', 'createRoleAssignment', 'deleteRoleAssignment', 'getEffectivePermissions'] as const) {
    jest.spyOn(api, operation);
  }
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

const OTHER_SESSION: Session = { ...MOCK_SESSIONS.tenantAdmin, userId: 'otro-admin', tenantId: MOCK_OTHER_TENANT_ID };

function SessionSwitcher() {
  const { signIn } = useSession();
  return (
    <button type="button" onClick={() => signIn(OTHER_SESSION)}>
      Cambiar de tenant
    </button>
  );
}

function renderUi(ui: React.ReactNode, api: RbacApi, memberships?: { id: string; label: string }[]) {
  const notifyError = jest.fn();
  const queryClient = createTestQueryClient({ notifyError });
  return {
    user: userEvent.setup(),
    notifyError,
    ...renderWithQueryClient(
      <SessionProvider initialSession={MOCK_SESSIONS.tenantAdmin}>
        <SessionSwitcher />
        <RbacApiProvider api={api} memberships={memberships}>
          {ui}
        </RbacApiProvider>
      </SessionProvider>,
      { queryClient },
    ),
  };
}

const renderPanel = (api: RbacApi, membershipId = NEW_MEMBERSHIP) =>
  renderUi(<MembershipRolesPanel membershipId={membershipId} membershipLabel={LABEL} />, api);

type User = ReturnType<typeof userEvent.setup>;

const roleSelect = () => screen.findByRole('combobox', { name: 'Rol para asignar' });
const assignButton = () => screen.getByRole('button', { name: 'Asignar rol' });
const assignedList = () => screen.findByRole('list', { name: `Roles asignados a ${LABEL}` });

async function chooseRole(user: User, name: string) {
  await user.selectOptions(await roleSelect(), name);
}

async function assignPayroll(user: User) {
  await chooseRole(user, 'Nómina');
  await waitFor(() => expect(assignButton()).toBeEnabled());
  await user.click(assignButton());
}

async function openRevoke(user: User, name: string) {
  await user.click(await screen.findByRole('button', { name: `Revocar rol ${name}` }));
  return screen.findByRole('alertdialog');
}

let successSpy: jest.SpyInstance;
beforeEach(() => {
  successSpy = jest.spyOn(notify, 'success').mockImplementation(() => 'toast');
});

describe('Roles de una membresía (FE-05-004)', () => {
  describe('asignar', () => {
    it('envía membershipId y roleId, invalida asignaciones y permisos efectivos', async () => {
      const api = mockApi();
      const { user, queryClient, notifyError } = renderPanel(api);
      const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
      expect(await screen.findByText('Sin roles asignados')).toBeInTheDocument();
      await assignPayroll(user);

      await assignedList();
      expect(api.createRoleAssignment).toHaveBeenCalledTimes(1);
      expect(api.createRoleAssignment).toHaveBeenCalledWith({ membershipId: NEW_MEMBERSHIP, roleId: PAYROLL_ROLE.id });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: roleAssignmentKeys.list({ membershipId: NEW_MEMBERSHIP }) });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: effectivePermissionsKey });
      await waitFor(() => expect(successSpy).toHaveBeenCalledWith('Rol asignado', `«Nómina» se asignó a ${LABEL}.`));
      expect(notifyError).not.toHaveBeenCalled();
    });

    it('muestra el rol asignado, con el foco en el título, y deja de ofrecerlo', async () => {
      const { user } = renderPanel(mockApi());
      await assignPayroll(user);
      expect(within(await assignedList()).getByText('Nómina')).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('heading', { name: `Roles de ${LABEL}` })).toHaveFocus());
      // Ya asignado: deja de ofrecerse.
      expect(within(await roleSelect()).queryByRole('option', { name: 'Nómina' })).not.toBeInTheDocument();
    });

    it('un rol que otra persona ya asignó (200 idempotente) es éxito, no error', async () => {
      const api = mockApi();
      const { user } = renderPanel(api);
      await chooseRole(user, 'Nómina');
      await waitFor(() => expect(assignButton()).toBeEnabled());
      await api.createRoleAssignment({ membershipId: NEW_MEMBERSHIP, roleId: PAYROLL_ROLE.id });
      await user.click(assignButton());

      expect(within(await assignedList()).getAllByRole('listitem')).toHaveLength(1);
      await waitFor(() => expect(successSpy).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('un rol con permisos que el actor no posee no se puede asignar, ni forzando el envío', async () => {
      const api = mockApi();
      const { user } = renderPanel(api);
      await chooseRole(user, 'Supervisor de sede');

      const hint = 'No puedes asignar este rol: incluye permisos que no posees (employees:read).';
      expect(await screen.findByText(hint)).toBeInTheDocument();
      expect(assignButton()).toBeDisabled();
      expect(assignButton()).toHaveAccessibleDescription(hint);
      fireEvent.submit(screen.getByRole('form'));
      expect(api.createRoleAssignment).not.toHaveBeenCalled();
    });

    it.each([
      [422, 'RBAC_PRIVILEGE_ESCALATION', 'No puedes asignar un rol con permisos que no posees.'],
      [422, 'RBAC_SCOPE_MISMATCH', 'El rol no corresponde al ámbito de la membresía.'],
      [404, 'NOT_FOUND', 'La membresía o el rol ya no existe.'],
      [403, 'FORBIDDEN', 'No tienes permiso para realizar esta acción.'],
    ])('%i %s: mensaje seguro con folio y sin cambios', async (status, code, message) => {
      const leaked = code === 'FORBIDDEN' ? undefined : 'SQLSTATE 23505 en membresia_roles';
      const api = mockApi({ failures: { createRoleAssignment: { status, code, message: leaked, requestId: 'req-assign' } } });
      const { user, notifyError } = renderPanel(api);
      await assignPayroll(user);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('No se pudo asignar «Nómina»');
      expect(alert).toHaveTextContent(message);
      expect(alert).toHaveTextContent('req-assign');
      expect(document.body).not.toHaveTextContent('SQLSTATE');
      expect(screen.getByText('Sin roles asignados')).toBeInTheDocument();
      expect(successSpy).not.toHaveBeenCalled();
      expect(notifyError).not.toHaveBeenCalled();
    });

    it('si no se pueden comprobar los permisos del rol no se asigna; se puede reintentar', async () => {
      const api = mockApi();
      jest.mocked(api.getRole).mockRejectedValueOnce(createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-detail' }));
      const { user } = renderPanel(api);
      await chooseRole(user, 'Nómina');

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('req-detail');
      expect(assignButton()).toBeDisabled();
      await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
      await waitFor(() => expect(assignButton()).toBeEnabled());
    });
  });

  describe('solo roles del mismo ámbito', () => {
    it('nunca ofrece roles de plataforma ni de otro tenant aunque la respuesta los traiga', async () => {
      const api = mockApi();
      jest.mocked(api.listRoles).mockResolvedValue({ items: [...MOCK_ROLES], page: { limit: 20, nextCursor: null, hasMore: false } });
      renderPanel(api);

      const options = within(await roleSelect()).getAllByRole('option').map((option) => option.textContent);
      expect(options).toEqual(['Elige un rol', 'Administrador', 'Empleado', 'Supervisor de sede', 'Nómina']);
    });

    it('listAssignableRoles: en plataforma no ofrece nada', () => {
      expect(listAssignableRoles(MOCK_ROLES, [], { scope: 'platform', tenantId: null })).toEqual([]);
    });

    it('useAssignRole rechaza un rol de plataforma sin llamar al adaptador', async () => {
      const api = mockApi();
      const QueryWrapper = createQueryWrapper(createTestQueryClient());
      const { result } = renderHook(() => useAssignRole(), {
        wrapper: ({ children }) => (
          <QueryWrapper>
            <RbacApiContext.Provider value={api}>{children}</RbacApiContext.Provider>
          </QueryWrapper>
        ),
      });
      await expect(
        act(() => result.current.mutateAsync({ membershipId: NEW_MEMBERSHIP, role: MOCK_PLATFORM_ROLES[0]! })),
      ).rejects.toMatchObject({ code: 'RBAC_SCOPE_MISMATCH', isClientError: true });
      expect(api.createRoleAssignment).not.toHaveBeenCalled();
    });

    it('carga más páginas de roles y ofrece los nuevos', async () => {
      const api = mockApi();
      const [admin, , , payroll] = MOCK_TENANT_ROLES;
      jest.mocked(api.listRoles).mockImplementation(async ({ cursor } = {}) =>
        cursor
          ? { items: [payroll!], page: { limit: 20, nextCursor: null, hasMore: false } }
          : { items: [admin!], page: { limit: 20, nextCursor: 'c2', hasMore: true } },
      );
      const { user } = renderPanel(api);
      expect(within(await roleSelect()).queryByRole('option', { name: 'Nómina' })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cargar más roles' }));
      expect(await screen.findByRole('option', { name: 'Nómina' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Cargar más roles' })).not.toBeInTheDocument();
    });
  });

  describe('revocar con confirmación', () => {
    it('confirmar llama DELETE, quita el rol y lleva el foco al título', async () => {
      const api = mockApi();
      const { user } = renderPanel(api, 'mock-membership-supervisor');
      const dialog = await openRevoke(user, 'Supervisor de sede');
      expect(dialog).toHaveTextContent('¿Revocar el rol «Supervisor de sede»?');
      expect(api.deleteRoleAssignment).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole('button', { name: 'Revocar' }));

      expect(await screen.findByText('Sin roles asignados')).toBeInTheDocument();
      expect(api.deleteRoleAssignment).toHaveBeenCalledTimes(1);
      expect(api.deleteRoleAssignment).toHaveBeenCalledWith({
        membershipId: 'mock-membership-supervisor',
        roleId: 'role-tenant-supervisor',
      });
      await waitFor(() => expect(successSpy).toHaveBeenCalledWith('Rol revocado', `«Supervisor de sede» ya no está asignado a ${LABEL}.`));
      await waitFor(() => expect(screen.getByRole('heading', { name: `Roles de ${LABEL}` })).toHaveFocus());
    });

    it('cancelar no revoca', async () => {
      const api = mockApi();
      const { user } = renderPanel(api, ADMIN_MEMBERSHIP);
      const dialog = await openRevoke(user, 'Administrador');
      await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(api.deleteRoleAssignment).not.toHaveBeenCalled();
      expect(within(await assignedList()).getByText('Administrador')).toBeInTheDocument();
    });

    it('último administrador: RBAC_LAST_ADMIN del mock se muestra seguro, con folio, y el rol sigue asignado', async () => {
      const api = mockApi();
      const { user, notifyError } = renderPanel(api, ADMIN_MEMBERSHIP);
      const dialog = await openRevoke(user, 'Administrador');
      await user.click(within(dialog).getByRole('button', { name: 'Revocar' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('No se pudo revocar «Administrador»');
      expect(alert).toHaveTextContent('Es el último administrador activo del tenant. Asigna antes el rol a otra persona.');
      expect(alert).toHaveTextContent('Folio de soporte:');
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(within(await assignedList()).getByText('Administrador')).toBeInTheDocument();
      expect(successSpy).not.toHaveBeenCalled();
      expect(notifyError).not.toHaveBeenCalled();
    });
  });

  describe('foco al cerrar el diálogo de revocar (FE-05-004-FIX)', () => {
    const dialogClosed = () => waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    const revokeAdminButton = () => screen.getByRole('button', { name: 'Revocar rol Administrador' });

    it.each(['Cancelar', 'Escape'])('%s lo devuelve al botón que lo abrió', async (how) => {
      const { user } = renderPanel(mockApi(), ADMIN_MEMBERSHIP);
      const dialog = await openRevoke(user, 'Administrador');
      if (how === 'Escape') {
        await user.keyboard('{Escape}');
      } else {
        await user.click(within(dialog).getByRole('button', { name: how }));
      }

      await dialogClosed();
      await waitFor(() => expect(revokeAdminButton()).toHaveFocus());
    });

    it('RBAC_LAST_ADMIN: vuelve al botón que lo abrió', async () => {
      const { user } = renderPanel(mockApi(), ADMIN_MEMBERSHIP);
      const dialog = await openRevoke(user, 'Administrador');
      await user.click(within(dialog).getByRole('button', { name: 'Revocar' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo revocar «Administrador»');
      await dialogClosed();
      await waitFor(() => expect(revokeAdminButton()).toHaveFocus());
    });

    it('NOT_FOUND: si al refrescar desaparece el botón que ya tenía el foco, pasa al título', async () => {
      const api = mockApi();
      const { user } = renderPanel(api, ADMIN_MEMBERSHIP);
      const dialog = await openRevoke(user, 'Administrador');
      let finishRefresh!: (value: Awaited<ReturnType<RbacApi['listRoleAssignments']>>) => void;
      jest.mocked(api.listRoleAssignments).mockReturnValueOnce(new Promise((resolve) => (finishRefresh = resolve)));
      jest.mocked(api.deleteRoleAssignment).mockRejectedValueOnce(createMockError({ status: 404, code: 'NOT_FOUND' }));
      await user.click(within(dialog).getByRole('button', { name: 'Revocar' }));

      await dialogClosed();
      await waitFor(() => expect(revokeAdminButton()).toHaveFocus());
      await act(async () => finishRefresh({ items: [] }));

      await waitFor(() => expect(screen.getByRole('heading', { name: `Roles de ${LABEL}` })).toHaveFocus());
      expect(screen.queryByRole('button', { name: 'Revocar rol Administrador' })).not.toBeInTheDocument();
    });
  });

  describe('permisos', () => {
    it('solo lectura: ve los roles sin asignar ni revocar', async () => {
      renderPanel(withPermissions(mockApi(), 'tenant', ['roles:read', 'role-assignments:read']), ADMIN_MEMBERSHIP);
      expect(within(await assignedList()).getByText('Administrador')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Revocar|Asignar/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    });

    it('solo create: asigna pero no revoca; solo delete: al revés', async () => {
      const first = renderPanel(withPermissions(mockApi(), 'tenant', ['roles:read', 'role-assignments:read', 'role-assignments:create']), ADMIN_MEMBERSHIP);
      expect(await roleSelect()).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Revocar/ })).not.toBeInTheDocument();
      first.unmount();

      renderPanel(withPermissions(mockApi(), 'tenant', ['roles:read', 'role-assignments:read', 'role-assignments:delete']), ADMIN_MEMBERSHIP);
      expect(await screen.findByRole('button', { name: 'Revocar rol Administrador' })).toBeInTheDocument();
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    });

    it('sin roles:read: muestra el id opaco, no pide roles y explica por qué no se asigna', async () => {
      const api = withPermissions(mockApi(), 'tenant', ALL.filter((key) => key !== 'roles:read'));
      renderPanel(api, ADMIN_MEMBERSHIP);
      expect(within(await assignedList()).getByText('role-tenant-admin')).toBeInTheDocument();
      expect(screen.getByText('Para asignar roles necesitas también permiso para ver los roles.')).toBeInTheDocument();
      expect(api.listRoles).not.toHaveBeenCalled();
      expect(api.getRole).not.toHaveBeenCalled();
    });

    it.each([
      ['sin role-assignments:read', 'tenant', ['roles:read']],
      ['en plataforma, aunque traiga claves de tenant', 'platform', ['platform-roles:read', ...ALL]],
    ] as const)('%s: acceso restringido sin pedir asignaciones', async (_case, scope, permissions) => {
      const api = withPermissions(mockApi(), scope, permissions);
      renderPanel(api);
      expect(await screen.findByText('No tienes permiso para ver los roles de esta membresía.')).toBeInTheDocument();
      expect(api.listRoleAssignments).not.toHaveBeenCalled();
    });
  });

  describe('estados de carga y error', () => {
    it('cargando', async () => {
      renderPanel(mockApi({ latencyMs: 20 }));
      expect(screen.getByRole('status')).toHaveTextContent('Cargando permisos…');
      expect(await screen.findByText('Cargando roles asignados…')).toBeInTheDocument();
      expect(await screen.findByText('Sin roles asignados')).toBeInTheDocument();
    });

    it.each([
      ['getEffectivePermissions', 'No pudimos verificar tus permisos'],
      ['listRoleAssignments', 'No pudimos cargar los roles asignados'],
      ['listRoles', 'No pudimos cargar los roles disponibles'],
    ] as const)('error en %s: folio y reintento', async (operation, title) => {
      const api = mockApi();
      jest.mocked(api[operation]).mockRejectedValueOnce(createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-500' }));
      const { user } = renderPanel(api);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(title);
      expect(alert).toHaveTextContent('req-500');
      await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
      expect(await roleSelect()).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('403 y 404 al leer las asignaciones', async () => {
      const denied = renderPanel(mockApi({ failures: { listRoleAssignments: { status: 403, code: 'FORBIDDEN' } } }));
      expect(await screen.findByText('No tienes permiso para ver los roles de esta membresía.')).toBeInTheDocument();
      denied.unmount();
      renderPanel(mockApi(), 'mock-membership-other-tenant');
      expect(await screen.findByRole('alert')).toHaveTextContent('La membresía o el rol ya no existe.');
    });

    it('un rol asignado que no está en la lista cargada se busca por id', async () => {
      const api = mockApi();
      jest.mocked(api.listRoles).mockResolvedValue({ items: [], page: { limit: 20, nextCursor: null, hasMore: false } });
      renderPanel(api, ADMIN_MEMBERSHIP);
      expect(await screen.findByRole('button', { name: 'Revocar rol Administrador' })).toBeInTheDocument();
      expect(screen.getByText('No hay más roles para asignar.')).toBeInTheDocument();
    });
  });

  describe('RolesPage', () => {
    const memberships = listMockMemberships(MOCK_SESSIONS.tenantAdmin);

    it('al elegir una membresía muestra sus roles; al cambiar de membresía descarta lo anterior', async () => {
      const { user } = renderUi(<MemoryRouter><RolesPage /></MemoryRouter>, mockApi(), memberships);
      const picker = await screen.findByRole('combobox', { name: 'Membresía' });
      await user.selectOptions(picker, 'Ana Torres (mock)');
      const list = await screen.findByRole('list', { name: 'Roles asignados a Ana Torres (mock)' });
      expect(within(list).getByText('Administrador')).toBeInTheDocument();
      await chooseRole(user, 'Nómina');

      await user.selectOptions(picker, 'Nora Gil (mock)');
      expect(await screen.findByText('Sin roles asignados')).toBeInTheDocument();
      expect(await roleSelect()).toHaveValue('');
    });

    it.each([
      ['sin membresías que elegir', ALL, []],
      ['sin role-assignments:read', ['roles:read'], memberships],
    ])('%s no hay sección de asignación', async (_case, permissions, options) => {
      renderUi(<MemoryRouter><RolesPage /></MemoryRouter>, withPermissions(mockApi(), 'tenant', permissions), [...options]);
      expect(await screen.findByRole('table')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Asignación de roles' })).not.toBeInTheDocument();
    });

    it('al cambiar la identidad de sesión se descarta la membresía elegida', async () => {
      const { user } = renderUi(<MemoryRouter><RolesPage /></MemoryRouter>, mockApi(), memberships);
      await user.selectOptions(await screen.findByRole('combobox', { name: 'Membresía' }), 'Ana Torres (mock)');
      expect(await screen.findByRole('heading', { name: 'Roles de Ana Torres (mock)' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cambiar de tenant' }));
      expect(screen.queryByRole('heading', { name: 'Roles de Ana Torres (mock)' })).not.toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Membresía' })).toHaveValue('');
    });
  });

  describe('aislamiento de sesión con una petición en vuelo', () => {
    it.each(['éxito', 'error'])('asignar (%s) se ignora si cambia la identidad', async (outcome) => {
      const api = mockApi();
      let settle = () => {};
      jest.mocked(api.createRoleAssignment).mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            settle = () =>
              outcome === 'éxito' ? resolve(MOCK_ROLE_ASSIGNMENTS[0]!) : reject(createMockError({ status: 409, code: 'CONFLICT' }));
          }),
      );
      const { user } = renderPanel(api);
      await assignPayroll(user);
      await user.click(screen.getByRole('button', { name: 'Cambiar de tenant' }));
      await act(async () => settle());

      expect(await roleSelect()).toHaveValue('');
      expect(successSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('revocar: el diálogo y el resultado se descartan', async () => {
      const api = mockApi();
      let reject = () => {};
      jest.mocked(api.deleteRoleAssignment).mockImplementation(
        () =>
          new Promise((_resolve, fail) => {
            reject = () => fail(createMockError({ status: 409, code: 'RBAC_LAST_ADMIN' }));
          }),
      );
      const { user } = renderPanel(api, ADMIN_MEMBERSHIP);
      const dialog = await openRevoke(user, 'Administrador');
      await user.click(within(dialog).getByRole('button', { name: 'Revocar' }));
      fireEvent.click(screen.getByText('Cambiar de tenant'));
      await act(async () => reject());

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});

/** `hidden: false` no encuentra nada dentro de un `aria-hidden`; el resto del archivo consulta con `hidden: true` y no lo vería. */
it('los controles son accesibles: asignar, lista de asignados, revocar y su diálogo', async () => {
  const STRICT = { hidden: false } as const;
  const { user } = renderPanel(mockApi());
  await roleSelect();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Rol para asignar', ...STRICT }), 'Nómina');
  await waitFor(() => expect(assignButton()).toBeEnabled());
  await user.click(screen.getByRole('button', { name: 'Asignar rol', ...STRICT }));
  await assignedList();
  const list = within(screen.getByRole('list', { name: `Roles asignados a ${LABEL}`, ...STRICT }));
  await user.click(list.getByRole('button', { name: 'Revocar rol Nómina', ...STRICT }));
  const dialog = within(await screen.findByRole('alertdialog', STRICT));
  expect(dialog.getByRole('button', { name: 'Revocar', ...STRICT })).toBeEnabled();
  expect(dialog.getByRole('button', { name: 'Cancelar', ...STRICT })).toBeEnabled();
});
