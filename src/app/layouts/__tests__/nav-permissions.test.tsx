import { focusManager, keepPreviousData, onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import { provideRbacApi, renderAppRoutes } from '@/app/__tests__/render-app-routes';
import { EMPLOYEE_NAV, PLATFORM_NAV, TENANT_NAV, type NavItem } from '@/app/layouts';
import { SessionScopedQueryProvider } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import { AUDIT_PERMISSIONS } from '@/modules/audit';
import { NOTIFICATIONS_PERMISSIONS } from '@/modules/notifications';
import { RBAC_PERMISSIONS, effectivePermissionsKey, type AuthorizationContext } from '@/modules/rbac';
import { MOCK_TENANT_ROLES, createMockError, createMockRbacApi, deriveAuthorizationContext } from '@/modules/rbac/mocks';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, useSession, type AppScope, type EffectivePermissions, type Session } from '@/shared/auth';
import { initialUiState, useUiStore } from '@/shared/state';
import { renderInRouter } from '@/test/render';
import { installSimulatedClock, settle, setupUser } from '@/test/simulated-clock';
import { visibleNavItems } from '../nav';

installSimulatedClock();

const { superadmin: SUPERADMIN, tenantAdmin: TENANT_ADMIN, employee: EMPLOYEE } = MOCK_SESSIONS;

const ALL_KEYS: string[] = [
  // Las de auditoría están en los dos módulos.
  ...new Set([...Object.values(RBAC_PERMISSIONS), ...Object.values(NOTIFICATIONS_PERMISSIONS), ...Object.values(AUDIT_PERMISSIONS)]),
];
const PLATFORM_KEYS = ALL_KEYS.filter((key) => key.startsWith('platform-'));
const TENANT_KEYS = ALL_KEYS.filter((key) => !key.startsWith('platform-'));

/** Matriz completa: ámbito, ruta, nombre y permiso exigido (`null`: ninguno). Una entrada nueva obliga a declararla aquí. */
const MATRIX = [
  ['platform', '/admin', 'Inicio', null],
  ['platform', '/admin/tenants', 'Tenants', null],
  ['platform', '/admin/roles', 'Roles', 'platform-roles:read'],
  ['platform', '/admin/auditoria', 'Auditoría', 'platform-audit:read'],
  ['tenant', '/app', 'Inicio', null],
  ['tenant', '/app/empleados', 'Empleados', null],
  ['tenant', '/app/roles', 'Roles', 'roles:read'],
  ['tenant', '/app/auditoria', 'Auditoría', 'audit:read'],
  ['tenant', '/app/notificaciones', 'Notificaciones', 'notifications:read'],
  ['tenant', '/app/notificaciones/preferencias', 'Mis preferencias', null],
  ['self', '/me', 'Inicio', null],
  ['self', '/me/perfil', 'Mi perfil', null],
  ['self', '/me/notificaciones', 'Mis preferencias', null],
] as const;

const NAV: Record<AppScope, readonly NavItem[]> = { platform: PLATFORM_NAV, tenant: TENANT_NAV, self: EMPLOYEE_NAV };
const SESSION: Record<AppScope, Session> = { platform: SUPERADMIN, tenant: TENANT_ADMIN, self: EMPLOYEE };
const HOME: Record<AppScope, string> = { platform: '/admin', tenant: '/app', self: '/me' };
const SCOPES: AppScope[] = ['platform', 'tenant', 'self'];

const granted = (scope: AppScope, permissions: readonly string[]): EffectivePermissions => ({ status: 'success', scope, permissions });
const labels = (items: readonly NavItem[]) => items.map((item) => item.label);
const labelsIn = (scope: AppScope, filter: (permission: string | null) => boolean = () => true) =>
  MATRIX.filter((row) => row[0] === scope && filter(row[3])).map((row) => row[2]);

const context = (session: Session, permissions: readonly string[]): AuthorizationContext => ({
  ...deriveAuthorizationContext(session),
  permissions: [...permissions],
});

type Respond = (session: Session) => Promise<AuthorizationContext>;

/** Adaptador mock con los permisos efectivos indicados; el resto de operaciones, las del mock. */
function provideEffective(respond: Respond) {
  const effective = jest.fn(respond);
  const listRoles = jest.fn();
  const factory = provideRbacApi((session) => {
    // Un solo rol: las páginas no necesitan más, y cada fila encarece las consultas por rol.
    const api = createMockRbacApi({ session, roles: MOCK_TENANT_ROLES.slice(0, 1) });
    return {
      ...api,
      getEffectivePermissions: () => effective(session!),
      listRoles: (...args) => {
        listRoles();
        return api.listRoles(...args);
      },
    };
  });
  return { effective, listRoles, factory };
}

const menu = () => screen.getByRole('navigation', { name: /^Navegación de/ });
const menuLabels = () =>
  within(menu())
    .getAllByRole('link')
    .map((link) => link.textContent);
/** Deja pasar un rato, para comprobar después que nada ha cambiado. */
const idle = () => settle(() => undefined, 20);

beforeEach(() => {
  localStorage.clear();
  useUiStore.setState(initialUiState);
});

afterEach(() => {
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});

describe('matriz de navegación', () => {
  it('cada entrada tiene exactamente el permiso acordado', () => {
    const actual = SCOPES.flatMap((scope) => NAV[scope].map((item) => [scope, item.to, item.label, item.permission ?? null]));
    expect(actual).toEqual(MATRIX);
  });

  it.each(MATRIX)('%s %s «%s» exige %s', (scope, to, _label, permission) => {
    const isVisible = (permissions: readonly string[]) =>
      visibleNavItems(NAV[scope], granted(scope, permissions)).some((item) => item.to === to);
    if (permission === null) {
      expect(isVisible([])).toBe(true);
    } else {
      expect(isVisible([permission])).toBe(true);
      expect(isVisible([])).toBe(false);
      expect(isVisible(ALL_KEYS.filter((key) => key !== permission))).toBe(false);
    }
  });

  it.each(SCOPES)('%s: sin permisos confirmados solo quedan las entradas sin permiso', (scope) => {
    for (const status of ['pending', 'error'] as const) {
      expect(labels(visibleNavItems(NAV[scope], { status }))).toEqual(labelsIn(scope, (permission) => permission === null));
    }
  });
});

describe('regla 3: plataforma y tenant no se mezclan', () => {
  /** Entradas que no pertenecen al ámbito del menú, por ruta o por permiso. */
  const misplaced = (scope: 'platform' | 'tenant', items: readonly NavItem[]) =>
    items.filter(({ to, permission }) => {
      const inScope = to === HOME[scope] || to.startsWith(`${HOME[scope]}/`);
      return !inScope || (permission !== undefined && permission.startsWith('platform-') !== (scope === 'platform'));
    });

  it('ningún menú tiene entradas del otro', () => {
    expect(misplaced('platform', PLATFORM_NAV)).toEqual([]);
    expect(misplaced('tenant', TENANT_NAV)).toEqual([]);
  });

  it.each([
    ['tenant con permiso de plataforma', 'tenant', '/app/tenants', 'platform-roles:read'],
    ['plataforma con permiso de tenant', 'platform', '/admin/expedientes', 'medical-records:read'],
    ['ruta de tenant en plataforma', 'platform', '/app/roles', undefined],
    ['ruta de plataforma en tenant', 'tenant', '/admin/roles', undefined],
  ] as const)('la comprobación detecta: %s', (_label, scope, to, permission) => {
    const item: NavItem = { to, label: 'X', icon: () => null, permission } as unknown as NavItem;
    expect(misplaced(scope, [...NAV[scope], item])).toEqual([item]);
    if (permission) {
      // Y aunque se colara, no se mostraría con los permisos del otro ámbito.
      expect(visibleNavItems([item], granted(scope, [permission]))).toEqual([]);
    }
  });

  it('plataforma no tiene ninguna entrada de notificaciones', () => {
    expect(PLATFORM_NAV.filter(({ to, permission }) => /notifi/.test(`${to} ${permission}`))).toEqual([]);
  });

  it('SuperAdmin con todos los permisos, también los de tenant, solo ve entradas de plataforma', async () => {
    provideEffective(async (session) => context(session, ALL_KEYS));
    renderAppRoutes({ initialPath: '/admin', session: SUPERADMIN });

    await waitFor(() => expect(menuLabels()).toEqual(['Inicio', 'Tenants', 'Roles', 'Auditoría']));
    for (const link of within(menu()).getAllByRole('link')) {
      expect(link.getAttribute('href')).toMatch(/^\/admin(\/|$)/);
    }
  });
});

describe('menú de cada layout según el permiso efectivo', () => {
  it.each(SCOPES)('%s: con los permisos de su ámbito ve todas sus entradas', async (scope) => {
    provideEffective(async (session) => context(session, scope === 'platform' ? PLATFORM_KEYS : TENANT_KEYS));
    renderAppRoutes({ initialPath: HOME[scope], session: SESSION[scope] });
    await waitFor(() => expect(menuLabels()).toEqual(labelsIn(scope)));
  });

  it.each([
    ['platform', TENANT_KEYS],
    ['platform', []],
    ['tenant', PLATFORM_KEYS],
    ['tenant', []],
  ] as const)('%s con el rol mock pero sin su permiso (%j): sin «Roles»', async (scope, permissions) => {
    const { effective } = provideEffective(async (session) => context(session, permissions));
    renderAppRoutes({ initialPath: HOME[scope], session: SESSION[scope] });
    await waitFor(() => expect(effective).toHaveBeenCalledTimes(1));
    await idle();
    expect(menuLabels()).toEqual(labelsIn(scope, (permission) => permission === null));
  });

  it('el menú móvil aplica el mismo filtro', async () => {
    provideEffective(async (session) => context(session, []));
    const user = setupUser();
    renderAppRoutes({ initialPath: '/app', session: TENANT_ADMIN });
    await user.click(await screen.findByRole('button', { name: 'Abrir menú' }));
    const dialog = await screen.findByRole('dialog', { name: 'Menú' });
    await idle();
    expect(within(dialog).getAllByRole('link').map((link) => link.textContent)).toEqual(['Inicio', 'Empleados', 'Mis preferencias']);
  });

  describe('un solo provider: el menú y las páginas comparten adaptador y consulta de permisos', () => {
    function setup(initialPath: string) {
      const { effective, factory } = provideEffective(async (session) => context(session, TENANT_KEYS));
      // Como en la app, la respuesta no caduca al instante; si no, cada pantalla la revalidaría al montarse.
      const queryClient = createTestQueryClient();
      const defaults = queryClient.getDefaultOptions();
      queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, staleTime: 30_000 } });
      const user = setupUser();
      renderAppRoutes({ initialPath, session: TENANT_ADMIN, queryClient });
      const expectShared = () => {
        expect(factory).toHaveBeenCalledTimes(1);
        expect(effective).toHaveBeenCalledTimes(1);
      };
      return { user, expectShared };
    }

    it('del menú a «Roles»', async () => {
      const { user, expectShared } = setup('/app');
      await user.click(await screen.findByRole('link', { name: 'Roles' }));
      expect(await screen.findByRole('table')).toBeInTheDocument();
      expectShared();
    });

    it('de «Roles» a la auditoría', async () => {
      const { user, expectShared } = setup('/app/roles');
      await user.click(await screen.findByRole('link', { name: 'Ver auditoría' }));
      expect(await screen.findByRole('heading', { level: 1, name: 'Auditoría' })).toBeInTheDocument();
      expect(await screen.findByRole('table')).toBeInTheDocument();
      expectShared();
    });
  });
});

describe('falla cerrada según la tabla de estados de permissions.ts', () => {
  const OPEN = ['Inicio', 'Empleados', 'Mis preferencias'];
  const ALL = ['Inicio', 'Empleados', 'Roles', 'Auditoría', 'Notificaciones', 'Mis preferencias'];
  const never = () => new Promise<never>(() => undefined);
  const unavailable = () => createMockError({ status: 500, code: 'INTERNAL_ERROR' });
  const invalidate = (client: QueryClient) => act(() => void client.invalidateQueries({ queryKey: effectivePermissionsKey }));

  function renderTenant(respond: Respond, queryClient?: QueryClient) {
    const { effective } = provideEffective(respond);
    return { effective, ...renderAppRoutes({ initialPath: '/app', session: TENANT_ADMIN, queryClient }) };
  }
  const ok: Respond = async (session) => context(session, TENANT_KEYS);

  it('pendientes', async () => {
    renderTenant(never);
    await idle();
    expect(menuLabels()).toEqual(OPEN);
  });

  it('error, y reaparece cuando una respuesta los confirma', async () => {
    let fails = true;
    const { effective, queryClient } = renderTenant((session) => (fails ? Promise.reject(unavailable()) : ok(session)));
    await waitFor(() => expect(effective).toHaveBeenCalledTimes(1));
    await idle();
    expect(menuLabels()).toEqual(OPEN);

    fails = false;
    invalidate(queryClient);
    await waitFor(() => expect(menuLabels()).toEqual(ALL));
  });

  it('error al recargar, con una respuesta anterior', async () => {
    const { effective, queryClient } = renderTenant(ok);
    await waitFor(() => expect(menuLabels()).toEqual(ALL));
    effective.mockRejectedValueOnce(unavailable());
    invalidate(queryClient);
    await waitFor(() => expect(menuLabels()).toEqual(OPEN));
  });

  it('placeholder', async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryDefaults(effectivePermissionsKey, { placeholderData: context(TENANT_ADMIN, TENANT_KEYS) });
    renderTenant(never, queryClient);
    await idle();
    expect(menuLabels()).toEqual(OPEN);
  });

  it('invalidados al montar', async () => {
    const queryClient = createTestQueryClient();
    const defaults = queryClient.getDefaultOptions();
    queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, gcTime: 60_000 } });
    const first = renderTenant(ok, queryClient);
    await waitFor(() => expect(menuLabels()).toEqual(ALL));
    first.unmount();
    await act(() => queryClient.invalidateQueries({ queryKey: effectivePermissionsKey }));

    renderTenant(never, queryClient);
    await idle();
    expect(menuLabels()).toEqual(OPEN);
    queryClient.clear();
  });

  it('invalidados con la recarga en pausa', async () => {
    const { queryClient } = renderTenant(ok);
    await waitFor(() => expect(menuLabels()).toEqual(ALL));
    act(() => onlineManager.setOnline(false));
    invalidate(queryClient);
    await waitFor(() => expect(menuLabels()).toEqual(OPEN));

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(menuLabels()).toEqual(ALL));
  });

  it('invalidados con el menú montado: se conserva hasta la respuesta, que manda', async () => {
    const { effective, queryClient } = renderTenant(ok);
    await waitFor(() => expect(menuLabels()).toEqual(ALL));
    let respond!: (value: AuthorizationContext) => void;
    effective.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    invalidate(queryClient);
    await idle();
    expect(menuLabels()).toEqual(ALL);
    act(() => respond(context(TENANT_ADMIN, [])));
    await waitFor(() => expect(menuLabels()).toEqual(OPEN));
  });

  it.each([
    ['null', null],
    ['sin permissions', { scope: 'tenant' }],
    ['permissions no es un array', { scope: 'tenant', permissions: 'roles:read' }],
    ['scope desconocido', { scope: 'global', permissions: ['roles:read'] }],
  ])('respuesta mal formada: %s', async (_label, body) => {
    const { effective } = renderTenant(async () => body as unknown as AuthorizationContext);
    await waitFor(() => expect(effective).toHaveBeenCalled());
    await idle();
    expect(menuLabels()).toEqual(OPEN);
  });
});

describe('cambio de identidad', () => {
  const OTHER: Session = { ...TENANT_ADMIN, userId: 'mock-tenant-admin-2', tenantId: 'mock-other-tenant' };
  let signIn!: (session: Session) => void;
  function Controls() {
    signIn = useSession().signIn;
    return null;
  }
  /** Los permisos del segundo usuario nunca llegan. */
  const onlyFirst: Respond = async (session) =>
    session.userId === OTHER.userId ? new Promise<never>(() => undefined) : context(session, TENANT_KEYS);

  it('el menú no conserva entradas de la sesión anterior', async () => {
    provideEffective(onlyFirst);
    renderInRouter(
      <SessionScopedQueryProvider>
        <Controls />
        <AppRoutes />
      </SessionScopedQueryProvider>,
      { initialPath: '/app', session: TENANT_ADMIN },
    );
    await waitFor(() => expect(menuLabels()).toEqual(expect.arrayContaining(['Roles', 'Notificaciones'])));

    act(() => signIn(OTHER));
    expect(menuLabels()).toEqual(['Inicio', 'Empleados', 'Mis preferencias']);
    await idle();
    expect(menuLabels()).toEqual(['Inicio', 'Empleados', 'Mis preferencias']);
  });

  it('tampoco si compartieran QueryClient y se conservaran los datos previos', async () => {
    provideEffective(onlyFirst);
    const queryClient = createTestQueryClient();
    queryClient.setQueryDefaults(effectivePermissionsKey, { placeholderData: keepPreviousData });
    renderAppRoutes({ initialPath: '/app', session: TENANT_ADMIN, queryClient, extra: <Controls /> });
    await waitFor(() => expect(menuLabels()).toEqual(expect.arrayContaining(['Roles', 'Notificaciones'])));

    act(() => signIn(OTHER));
    expect(menuLabels()).toEqual(['Inicio', 'Empleados', 'Mis preferencias']);
    await idle();
    expect(menuLabels()).toEqual(['Inicio', 'Empleados', 'Mis preferencias']);
  });
});

describe('el filtro es solo UX: la página se protege sola', () => {
  it.each([
    ['/app/roles', TENANT_ADMIN, 'No tienes permiso'],
    ['/admin/roles', SUPERADMIN, 'No tienes permiso'],
  ] as const)('URL directa a %s sin permiso: denegada y sin pedir datos', async (path, session, message) => {
    const { listRoles } = provideEffective(async (current) => context(current, []));
    const { location } = renderAppRoutes({ initialPath: path, session });

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(location.current?.pathname).toBe(path);
    expect(within(menu()).queryByRole('link', { name: 'Roles' })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(listRoles).not.toHaveBeenCalled();
  });
});

describe('/me (ámbito self)', () => {
  it('solo pide los permisos efectivos, que en self no dan 403', async () => {
    const operations: string[] = [];
    let result: Promise<AuthorizationContext> | undefined;
    provideRbacApi((session) => {
      const api = createMockRbacApi({ session });
      return new Proxy(api, {
        get(target, name, receiver) {
          operations.push(String(name));
          if (name === 'getEffectivePermissions') {
            return () => (result = target.getEffectivePermissions());
          }
          return Reflect.get(target, name, receiver) as unknown;
        },
      });
    });
    const user = setupUser();
    renderAppRoutes({ initialPath: '/me', session: EMPLOYEE });
    await waitFor(() => expect(result).toBeDefined());
    await expect(result).resolves.toMatchObject({ scope: 'self', permissions: [] });
    await user.click(within(menu()).getByRole('link', { name: 'Mi perfil' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi perfil' })).toBeInTheDocument();
    expect(new Set(operations)).toEqual(new Set(['getEffectivePermissions']));
  });

  it('si la petición fallara con 403, el portal sigue completo y sin avisos', async () => {
    const notifyError = jest.fn();
    const { effective } = provideEffective(() => Promise.reject(createMockError({ status: 403, code: 'FORBIDDEN' })));
    renderAppRoutes({ initialPath: '/me', session: EMPLOYEE, queryClient: createTestQueryClient({ notifyError }) });
    await waitFor(() => expect(effective).toHaveBeenCalledTimes(1));
    await idle();
    expect(menuLabels()).toEqual(['Inicio', 'Mi perfil', 'Mis preferencias']);
    expect(screen.getByRole('heading', { level: 1, name: 'Mi portal' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(notifyError).not.toHaveBeenCalled();
  });
});

describe('sin acceso al ámbito', () => {
  it.each([
    ['/login', null],
    ['/admin', TENANT_ADMIN],
    ['/app', EMPLOYEE],
  ] as const)('%s no crea el adaptador ni pide permisos', async (path, session) => {
    const { effective, factory } = provideEffective(async (current) => context(current, []));
    renderAppRoutes({ initialPath: path, session });
    await idle();
    expect(factory).not.toHaveBeenCalled();
    expect(effective).not.toHaveBeenCalled();
  });
});
