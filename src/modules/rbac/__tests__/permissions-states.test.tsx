import { focusManager, onlineManager } from '@tanstack/react-query';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { createTestQueryClient, renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider } from '@/shared/auth';
import { MembershipRolesPanel, RbacApiProvider, RolesPage, effectivePermissionsKey, type AuthorizationContext } from '..';
import { useSessionIdentity } from '../hooks/useSessionIdentity';
import { MOCK_TENANT_ROLES, createMockError, createMockRbacApi, deriveAuthorizationContext } from '../mocks';

// Como `FAST` en `helpers.tsx` de auditoría: con el equipo cargado estos tests superaban los 5 s.
// La carga, el error y «Reintentar» se comprueban aquí con `STRICT`;
// el formulario, en «el formulario es accesible»; el resto, en los tests de cada pantalla.
configure({ defaultHidden: true });
const STRICT = { hidden: false } as const;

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
    ui: <MemoryRouter><RolesPage /></MemoryRouter>,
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

afterEach(() => {
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
});

describe.each(SCREENS)('$name: estados de los permisos efectivos (FE-05-005-FIX2)', ({ ui, denied, expectContent, expectNoAccess }) => {
  it('primera carga: «Cargando permisos…» sin acceso', async () => {
    const ctx = setup();
    ctx.show(ui);
    expectLoading();
    expect(screen.getByRole('status', STRICT)).toBeInTheDocument();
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
    const alert = await screen.findByRole('alert', STRICT);
    expect(alert).toHaveTextContent(ERROR_TITLE);
    expect(alert).toHaveTextContent('req-500');
    expect(within(alert).getByRole('button', { name: 'Reintentar', ...STRICT })).toBeEnabled();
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

describe.each(SCREENS)('$name: «Reintentar» (FE-05-005-FIX3 L-4)', ({ name, ui, expectContent, expectNoAccess }) => {
  const focusTarget = () =>
    name === 'MembershipRolesPanel'
      ? screen.getByRole('group', { name: 'Roles de Nora Gil' })
      : screen.getByRole('heading', { level: 1, name: 'Roles' });
  const fails = (ctx: Setup, index: number) =>
    ctx.reject(index, createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: `req-${index}` }));

  it.each<[string, boolean, (ctx: Setup) => Promise<void>]>([
    ['sin respuesta anterior', false, (ctx) => fails(ctx, 0)],
    ['con respuesta anterior', true, (ctx) => fails(ctx, 0)],
    ['con respuesta mal formada', false, (ctx) => ctx.resolve(0, null)],
  ])('%s: muestra la carga, no duplica la petición y no pierde el foco', async (_label, seeded, breakIt) => {
    const user = userEvent.setup();
    const ctx = setup();
    if (seeded) {
      await ctx.seedInvalidated();
    }
    ctx.show(ui);
    await breakIt(ctx);
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    // Dos clics en la misma tarea, antes de que la pantalla se actualice.
    act(() => {
      retry.click();
      retry.click();
    });
    await waitFor(expectLoading);
    expect(ctx.load).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(focusTarget()).toHaveFocus();
    expectNoAccess(ctx);

    // Vuelve a fallar: el error reaparece y el teclado también sirve.
    await fails(ctx, 1);
    const again = await screen.findByRole('button', { name: 'Reintentar' });
    expect(focusTarget()).toHaveFocus();
    again.focus();
    await user.keyboard('{Enter}');
    await waitFor(expectLoading);
    expect(ctx.load).toHaveBeenCalledTimes(3);
    await ctx.resolve(2, GRANTED);
    expect(await expectContent()).toBeInTheDocument();
    expect(focusTarget()).toHaveFocus();
  });

  it('una recarga en segundo plano que sustituye al botón enfocado tampoco deja el foco en <body>', async () => {
    const ctx = setup();
    ctx.show(ui);
    await fails(ctx, 0);
    (await screen.findByRole('button', { name: 'Reintentar' })).focus();
    act(() => void ctx.queryClient.invalidateQueries({ queryKey: effectivePermissionsKey }));
    await waitFor(expectLoading);
    expect(focusTarget()).toHaveFocus();
  });
});

describe('RolesPage: formulario de rol y pausas (FE-05-005-FIX3 M-1)', () => {
  const button = (name: string) => screen.findByRole('button', { name });
  const nameField = () => screen.findByRole('textbox', { name: /Nombre/ });
  const expectNoForm = () => expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

  async function openForm(opener: string) {
    const user = userEvent.setup();
    const ctx = setup();
    ctx.show(<MemoryRouter><RolesPage /></MemoryRouter>);
    await ctx.resolve(0, GRANTED);
    await user.click(await button(opener));
    const field = await nameField();
    // Sin teclear: cada pulsación vuelve a pintar la página.
    act(() => field.focus());
    fireEvent.change(field, { target: { value: 'Coordinación' } });
    return { user, ctx, field };
  }

  it('el formulario es accesible', async () => {
    const user = userEvent.setup();
    const ctx = setup();
    ctx.show(<MemoryRouter><RolesPage /></MemoryRouter>);
    await ctx.resolve(0, GRANTED);
    // `hidden: false`: falla si algo de esto queda dentro de un `aria-hidden`.
    const strict = (role: string, name: string | RegExp) => screen.getByRole(role, { name, ...STRICT });
    await button('Editar rol Nómina');
    expect(strict('button', 'Editar rol Nómina')).toBeEnabled();
    await user.click(strict('button', 'Nuevo rol'));
    expect(strict('textbox', /Nombre/)).toBeEnabled();
    expect(strict('textbox', 'Descripción')).toBeEnabled();
    expect(strict('button', 'Crear rol')).toBeEnabled();
    expect(strict('button', 'Cancelar')).toBeEnabled();
  });

  it('staleTime superado, sin conexión y con foco: la pausa no desmonta nada y conserva el texto', async () => {
    const { ctx, field } = await openForm('Nuevo rol');
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 31_000);
    onlineManager.setOnline(false);
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    const state = () => ctx.queryClient.getQueryCache().find({ queryKey: effectivePermissionsKey, exact: false })?.state;
    await waitFor(() => expect(state()?.fetchStatus).toBe('paused'));
    expect(state()?.isInvalidated).toBe(false);
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue('Coordinación');

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(ctx.load).toHaveBeenCalledTimes(2));
    expect(field).toBeInTheDocument();
    await ctx.resolve(1, GRANTED);
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue('Coordinación');
    expect(field).toHaveFocus();
  });

  async function pauseInvalidated(ctx: Setup) {
    onlineManager.setOnline(false);
    act(() => void ctx.queryClient.invalidateQueries({ queryKey: effectivePermissionsKey }));
    await waitFor(expectLoading);
    expectNoForm();
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(ctx.load).toHaveBeenCalledTimes(2));
    expectNoForm();
  }

  it.each(['Nuevo rol', 'Editar rol Nómina'])('pausa con invalidación en «%s»: deniega y al confirmar restaura el borrador', async (opener) => {
    const { ctx } = await openForm(opener);
    await pauseInvalidated(ctx);
    await ctx.resolve(1, GRANTED);
    expect(await nameField()).toHaveValue('Coordinación');
  });

  it('volver a pulsar «Editar» no reinicia el formulario ni pierde el borrador en una pausa posterior', async () => {
    const { user, ctx } = await openForm('Editar rol Nómina');
    await user.click(await button('Editar rol Nómina'));
    await pauseInvalidated(ctx);
    await ctx.resolve(1, GRANTED);
    expect(await nameField()).toHaveValue('Coordinación');
  });

  it.each(['Nuevo rol', 'Editar rol Nómina'])('cancelar en «%s» descarta el borrador', async (opener) => {
    const { user } = await openForm(opener);
    await user.click(await button('Cancelar'));
    await user.click(await button('Nuevo rol'));
    expect(await nameField()).toHaveValue('');
  });

  it('pausa con invalidación: si se retiró el permiso, el formulario no vuelve', async () => {
    const { ctx } = await openForm('Nuevo rol');
    await pauseInvalidated(ctx);
    await ctx.resolve(1, { ...GRANTED, permissions: ['roles:read'] });
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expectNoForm();
  });
});

it('RolesPage: elegir otra membresía durante la recarga que sigue a una asignación muestra carga, no «No tienes permiso»', async () => {
  const user = userEvent.setup();
  const ctx = setup();
  ctx.show(<MemoryRouter><RolesPage /></MemoryRouter>);
  await ctx.resolve(0, GRANTED);
  const memberships = await screen.findByLabelText('Membresía');
  await user.selectOptions(memberships, 'Nora Gil');
  await user.selectOptions(await screen.findByLabelText('Rol para asignar'), MOCK_TENANT_ROLES[3]!.name);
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
