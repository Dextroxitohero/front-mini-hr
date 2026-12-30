import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createTestQueryClient, renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider } from '@/shared/auth';
import { MembershipRolesPanel, RbacApiProvider, RolesPage, effectivePermissionsKey, type AuthorizationContext } from '..';
import { useSessionIdentity } from '../hooks/useSessionIdentity';
import { MOCK_TENANT_ROLES, createMockError, createMockRbacApi, deriveAuthorizationContext } from '../mocks';

const SESSION = MOCK_SESSIONS.tenantAdmin;
const GRANTED = deriveAuthorizationContext(SESSION);
const DENIED: AuthorizationContext = { ...GRANTED, permissions: [] };
const LOADING = 'Cargando permisos…';
const ERROR_TITLE = 'No pudimos verificar tus permisos';
const NO_PERMISSION = /No tienes permiso/;
const MEMBERSHIPS = [
  { id: 'mock-membership-new', label: 'Nora Gil' },
  { id: 'mock-membership-admin', label: 'Ana Ruiz' },
];

/** Cada petición de permisos queda pendiente hasta que la prueba la resuelve. */
function setup() {
  const api = createMockRbacApi({ session: SESSION });
  const pending: { resolve: (value: AuthorizationContext) => void; reject: (reason: unknown) => void }[] = [];
  const load = jest
    .spyOn(api, 'getEffectivePermissions')
    .mockImplementation(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
  jest.spyOn(api, 'listRoles');
  jest.spyOn(api, 'listRoleAssignments');
  const queryClient = createTestQueryClient();
  // Como en la app: montar otro panel no repite una respuesta reciente; solo la invalidación la vuelve a pedir.
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, staleTime: 30_000 } });
  let identity = '';
  function Identity() {
    identity = useSessionIdentity();
    return null;
  }
  const show = (ui: React.ReactNode) =>
    renderWithQueryClient(
      <SessionProvider initialSession={SESSION}>
        <RbacApiProvider api={api} memberships={MEMBERSHIPS}>
          <Identity />
          {ui}
        </RbacApiProvider>
      </SessionProvider>,
      { queryClient },
    );
  return {
    api,
    load,
    queryClient,
    show,
    resolve: (index: number, value: unknown) => act(async () => pending[index]!.resolve(value as AuthorizationContext)),
    reject: (index: number, reason: unknown) => act(async () => pending[index]!.reject(reason)),
    /** Deja en caché una respuesta que concede todo, ya invalidada. */
    seedInvalidated: async () => {
      const probe = show(null);
      probe.unmount();
      queryClient.setQueryData([...effectivePermissionsKey, identity], GRANTED);
      await queryClient.invalidateQueries({ queryKey: effectivePermissionsKey });
    },
  };
}

type Setup = ReturnType<typeof setup>;

const SCREENS = [
  {
    name: 'RolesPage',
    ui: <RolesPage />,
    denied: 'No tienes permiso para ver los roles.',
    expectContent: () => screen.findByRole('button', { name: 'Eliminar rol Nómina' }),
    expectNoAccess: ({ api }: Setup) => {
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Nuevo rol' })).not.toBeInTheDocument();
      expect(api.listRoles).not.toHaveBeenCalled();
    },
  },
  {
    name: 'MembershipRolesPanel',
    ui: <MembershipRolesPanel membershipId="mock-membership-new" membershipLabel="Nora Gil" />,
    denied: 'No tienes permiso para ver los roles de esta membresía.',
    expectContent: () => screen.findByText('Sin roles asignados'),
    expectNoAccess: ({ api }: Setup) => {
      expect(screen.queryByRole('region')).not.toBeInTheDocument();
      expect(api.listRoleAssignments).not.toHaveBeenCalled();
    },
  },
];

function expectLoading() {
  expect(screen.getByRole('status')).toHaveTextContent(LOADING);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByText(NO_PERMISSION)).not.toBeInTheDocument();
}

afterEach(() => onlineManager.setOnline(true));

describe.each(SCREENS)('$name: estados de los permisos efectivos (FE-05-005-FIX2)', ({ ui, denied, expectContent, expectNoAccess }) => {
  it('primera carga: «Cargando permisos…» sin acceso', async () => {
    const ctx = setup();
    ctx.show(ui);
    expectLoading();
    expectNoAccess(ctx);
    await ctx.resolve(0, GRANTED);
    expect(await expectContent()).toBeInTheDocument();
  });

  it.each([
    ['y concede si se confirman', GRANTED, true],
    ['y deniega si se retiraron', DENIED, false],
  ])('montada con la caché invalidada: carga, no «No tienes permiso», %s', async (_label, next, granted) => {
    const ctx = setup();
    await ctx.seedInvalidated();
    ctx.show(ui);
    expectLoading();
    await act(async () => undefined);
    expectLoading();
    expectNoAccess(ctx);
    expect(ctx.load).toHaveBeenCalledTimes(1);

    await ctx.resolve(0, next);
    if (granted) {
      expect(await expectContent()).toBeInTheDocument();
      expect(screen.queryByText(NO_PERMISSION)).not.toBeInTheDocument();
    } else {
      expect(await screen.findByText(denied)).toBeInTheDocument();
      expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
      expectNoAccess(ctx);
    }
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['sin scope', { ...GRANTED, scope: undefined }],
    ['permissions no es un array', { ...GRANTED, permissions: 'roles:read' }],
  ])('respuesta mal formada (%s): error con reintento, no «No tienes permiso»', async (_label, response) => {
    const ctx = setup();
    ctx.show(ui);
    await ctx.resolve(0, response);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(ERROR_TITLE);
    expect(alert).toHaveTextContent('Recibimos una respuesta inesperada del servidor.');
    expect(screen.queryByText(NO_PERMISSION)).not.toBeInTheDocument();
    expectNoAccess(ctx);

    await userEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(ctx.load).toHaveBeenCalledTimes(2);
    expectNoAccess(ctx);
    await ctx.resolve(1, GRANTED);
    expect(await expectContent()).toBeInTheDocument();
  });

  it('la petición falla: error con folio, no «No tienes permiso»', async () => {
    const ctx = setup();
    await ctx.seedInvalidated();
    ctx.show(ui);
    await ctx.reject(0, createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-500' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(ERROR_TITLE);
    expect(alert).toHaveTextContent('req-500');
    expect(screen.queryByText(NO_PERMISSION)).not.toBeInTheDocument();
    expectNoAccess(ctx);
  });

  it('recarga sin conexión con la pantalla abierta: vuelve a «Cargando permisos…» hasta la respuesta', async () => {
    const ctx = setup();
    ctx.show(ui);
    await ctx.resolve(0, GRANTED);
    const content = await expectContent();

    onlineManager.setOnline(false);
    act(() => void ctx.queryClient.invalidateQueries({ queryKey: effectivePermissionsKey }));
    await waitFor(expectLoading);
    expect(content).not.toBeInTheDocument();
    expect(ctx.load).toHaveBeenCalledTimes(1);

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(ctx.load).toHaveBeenCalledTimes(2));
    expectLoading();
    await ctx.resolve(1, GRANTED);
    expect(await expectContent()).toBeInTheDocument();
  });
});

it('RolesPage: elegir otra membresía durante la recarga que sigue a una asignación muestra carga, no «No tienes permiso»', async () => {
  const user = userEvent.setup();
  const ctx = setup();
  ctx.show(<RolesPage />);
  await ctx.resolve(0, GRANTED);
  const memberships = await screen.findByRole('combobox', { name: 'Membresía' });
  await user.selectOptions(memberships, 'Nora Gil');
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Rol para asignar' }), MOCK_TENANT_ROLES[3]!.name);
  const assign = screen.getByRole('button', { name: 'Asignar rol' });
  await waitFor(() => expect(assign).toBeEnabled());
  await user.click(assign);
  await waitFor(() => expect(ctx.load).toHaveBeenCalledTimes(2));

  // Con conexión, lo ya montado conserva lo confirmado: ni la página ni el selector se desmontan.
  expect(memberships).toBeInTheDocument();
  jest.mocked(ctx.api.listRoleAssignments).mockClear();
  await user.selectOptions(memberships, 'Ana Ruiz');
  expect(screen.getByText(LOADING)).toBeInTheDocument();
  expect(screen.queryByText(NO_PERMISSION)).not.toBeInTheDocument();
  expect(ctx.api.listRoleAssignments).not.toHaveBeenCalled();

  await ctx.resolve(1, GRANTED);
  expect(await screen.findByRole('heading', { name: 'Roles de Ana Ruiz' })).toBeInTheDocument();
  expect(memberships).toBeInTheDocument();
  expect(ctx.load).toHaveBeenCalledTimes(2);
});
