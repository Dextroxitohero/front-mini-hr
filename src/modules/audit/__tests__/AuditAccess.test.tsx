import { act, configure, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import type { AuthorizationContext } from '@/modules/rbac';
import { createMockError, createMockRbacApi, deriveAuthorizationContext } from '@/modules/rbac/mocks';
import { shouldRetryQuery } from '@/shared/api/query';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';
import {
  ACTOR,
  DENIED,
  EVENT,
  LOG,
  SESSION,
  build,
  cached,
  failure,
  findTable,
  forbidden,
  lastingClient,
  loadMore,
  main,
  mockApi,
  pageOf,
  refocusWindow,
  renderAudit,
  rows,
  unauthenticated,
} from './helpers';

// Como `FAST` en `helpers.tsx`: con el equipo cargado estos tests superaban los 5 s.
// Los enlaces del menú y de vuelta se comprueban aquí de forma estricta; los de la lista, en
// `AuditLog.test.tsx`.
configure({ defaultHidden: true });

const { superadmin: SUPERADMIN, employee: EMPLOYEE } = MOCK_SESSIONS;
const ADMIN_LOG = '/admin/auditoria';
const PLATFORM_EVENT = { ...EVENT, tenantId: null, actor: { type: 'platform', id: ACTOR } };

function provideEffective(respond: (session: Session) => Promise<AuthorizationContext>) {
  const effective = jest.fn(respond);
  provideRbacApi((session) => ({ ...createMockRbacApi({ session }), getEffectivePermissions: () => effective(session!) }));
  return effective;
}
const context = (session: Session, permissions: string[], extra: Partial<AuthorizationContext> = {}): AuthorizationContext => ({
  ...deriveAuthorizationContext(session),
  permissions,
  ...extra,
});
const grant = (...permissions: string[]) => provideEffective(async (session) => context(session, permissions));
const menu = () => within(screen.getByRole('navigation', { name: /^Navegación de/ }));

afterEach(() => focusManager.setFocused(undefined));

describe.each([
  ['tenant', LOG, SESSION, 'audit:read', EVENT, 'platform-audit:read'],
  ['plataforma', ADMIN_LOG, SUPERADMIN, 'platform-audit:read', PLATFORM_EVENT, 'audit:read'],
] as const)('%s', (_scope, log, session, read, event, otherScopeRead) => {
  it('con el permiso: el menú lleva a la lista, y la lista al detalle', async () => {
    grant(read);
    const { user, location } = renderAudit(mockApi([event], session).api, log.replace('/auditoria', ''), { session });
    await user.click(await menu().findByRole('link', { name: 'Auditoría', hidden: false }));
    expect(location.current?.pathname).toBe(log);
    await user.click(within(await findTable()).getByRole('link'));
    expect(location.current?.pathname).toBe(`${log}/evt-1`);
    expect(await main().findByText('Id del evento')).toBeInTheDocument();
  });

  it('con el permiso: el detalle marca su entrada en el menú y vuelve a la lista', async () => {
    grant(read);
    const { user, location } = renderAudit(mockApi([event], session).api, `${log}/evt-1`, { session });
    expect(await main().findByText('Id del evento')).toBeInTheDocument();
    expect(menu().getByRole('link', { name: 'Auditoría' })).toHaveAttribute('aria-current', 'page');
    await user.click(main().getByRole('link', { name: 'Volver a auditoría', hidden: false }));
    expect(location.current?.pathname).toBe(log);
    expect(await findTable()).toBeInTheDocument();
  });

  describe.each([log, `${log}/evt-1`])('%s falla cerrada', (path) => {
    function setup() {
      const { api, list, get } = mockApi([event], session);
      const view = renderAudit(api, path, { session });
      const expectClosed = () => {
        expect(list).not.toHaveBeenCalled();
        expect(get).not.toHaveBeenCalled();
        expect(screen.queryByRole('form', { name: 'Filtros' })).not.toBeInTheDocument();
      };
      return { ...view, expectClosed };
    }

    it.each([
      ['sin permisos', []],
      ['solo con la exportación', ['audit:export', 'platform-audit:export']],
      ['con la clave del otro ámbito', [otherScopeRead]],
    ])('%s: denegado, sin entrada en el menú y sin pedir nada', async (_label, permissions) => {
      grant(...permissions);
      const { expectClosed } = setup();
      expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
      expect(menu().queryByRole('link', { name: 'Auditoría' })).not.toBeInTheDocument();
      expectClosed();
    });

    it.each<[string, Partial<AuthorizationContext>]>([
      ['de otro tenant', { tenantId: 'mock-other-tenant' }],
      ['de ámbito self', { scope: 'self', permissions: ['audit:read', 'platform-audit:read'] }],
    ])('con un contexto efectivo %s: denegado', async (_label, extra) => {
      provideEffective(async (current) => context(current, [read], extra));
      const { expectClosed } = setup();
      expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
      expectClosed();
    });

    it('permisos pendientes: carga', async () => {
      provideEffective(() => new Promise(() => undefined));
      const { expectClosed } = setup();
      expect(await screen.findByText('Cargando permisos…')).toBeInTheDocument();
      expectClosed();
    });

    it('error de permisos: folio, y «Reintentar» abre la página con el foco en el título', async () => {
      const effective = grant(read);
      effective.mockRejectedValueOnce(createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-permisos' }));
      const { user, expectClosed } = setup();
      expect(await screen.findByRole('alert')).toHaveTextContent('req-permisos');
      expectClosed();
      await user.click(screen.getByRole('button', { name: 'Reintentar' }));
      expect(await main().findByText(ACTOR)).toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    });
  });
});

it.each([
  [LOG, EMPLOYEE],
  [LOG, SUPERADMIN],
  [ADMIN_LOG, SESSION],
])('%s no se abre con una sesión de otro ámbito', async (path, session) => {
  renderAudit(mockApi([EVENT]).api, path, { session });
  expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
});

it.each([LOG, `${LOG}/evt-1`])('%s: perder el permiso borra lo cargado de la caché', async (path) => {
  const effective = grant('audit:read');
  const queryClient = lastingClient();
  renderAudit(mockApi([EVENT]).api, path, { queryClient });
  await main().findByText(ACTOR);
  effective.mockImplementation(async (session) => context(session, []));
  await act(() => queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'audit-log' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
  expect(cached(queryClient)).toBe('[]');
  queryClient.clear();
});

it.each([LOG, `${LOG}/evt-1`])('%s: otra identidad con permiso no ve lo que cargó la anterior', async (path) => {
  grant('audit:read');
  let signIn!: (session: Session) => void;
  function Controls() {
    signIn = useSession().signIn;
    return null;
  }
  const { api, list, get } = mockApi([EVENT]);
  // Un mismo QueryClient para las dos: el aislamiento no depende solo de `SessionScopedQueryProvider`.
  const queryClient = lastingClient();
  renderAudit(api, path, { queryClient, extra: <Controls /> });
  await main().findByText(ACTOR);
  list.mockReturnValue(new Promise(() => undefined));
  get.mockReturnValue(new Promise(() => undefined));
  act(() => signIn({ ...SESSION, userId: 'otro', tenantId: 'mock-other-tenant' }));
  expect(screen.queryByText(ACTOR)).not.toBeInTheDocument();
  expect(await screen.findByText(/^Cargando (eventos de auditoría|el evento)…$/)).toBeInTheDocument();
  expect(cached(queryClient)).not.toContain(ACTOR);
  queryClient.clear();
});

describe('pérdida de acceso con eventos cargados', () => {
  beforeEach(() => void grant('audit:read'));

  it.each([
    ['403', forbidden(), DENIED],
    ['403 con otro code', createMockError({ status: 403, code: 'BUSINESS_RULE_VIOLATION' }), DENIED],
    ['FORBIDDEN con otro status', createMockError({ status: 400, code: 'FORBIDDEN' }), DENIED],
    ['401', unauthenticated(), 'Tu sesión no es válida'],
  ])('%s a mitad de la paginación: borra las páginas, y un 500 posterior no las devuelve', async (_label, error, text) => {
    const { api, list } = mockApi();
    // Páginas cortas: pintar las 20 filas reales es lo que más tarda.
    list.mockImplementation(async ({ cursor } = {}) => (cursor ? pageOf(build(4).slice(2), 'c2') : pageOf(build(2), 'c1')));
    const { user, queryClient } = renderAudit(api);
    const table = await findTable();
    await user.click(loadMore());
    await waitFor(() => expect(rows(table)).toHaveLength(4));

    list.mockRejectedValueOnce(error);
    await user.click(loadMore());
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(cached(queryClient)).not.toContain(ACTOR);

    list.mockRejectedValueOnce(failure('req-despues'));
    refocusWindow();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('req-despues'));
    expect(screen.queryByText(ACTOR)).not.toBeInTheDocument();

    refocusWindow();
    expect(rows(await findTable())).toHaveLength(2);
    expect(screen.queryByText(/en total/)).not.toBeInTheDocument();
  });

  it('borra también las listas con otros filtros y los detalles', async () => {
    const queryClient = lastingClient();
    const { api, list } = mockApi([EVENT]);
    const { user } = renderAudit(api, `${LOG}/evt-1`, { queryClient });
    await main().findByText(ACTOR);
    await user.click(main().getByRole('link', { name: 'Volver a auditoría' }));
    await findTable();
    list.mockRejectedValueOnce(forbidden());
    await user.selectOptions(main().getByLabelText('Resultado'), 'Realizado');
    await user.click(main().getByRole('button', { name: 'Aplicar filtros' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    expect(cached(queryClient)).not.toContain(ACTOR);
    queryClient.clear();
  });

  it.each([
    ['la lista', LOG],
    ['el detalle', `${LOG}/evt-1`],
  ])('cancelar con revert tras el borrado no devuelve los datos de %s', async (_label, path) => {
    const { api, list, get } = mockApi([EVENT]);
    const { queryClient } = renderAudit(api, path);
    await main().findByText(ACTOR);
    let cancelled = false;
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (!cancelled && event.type === 'updated' && event.action.type === 'setState') {
        cancelled = true;
        void queryClient.cancelQueries({ queryKey: ['audit-log'] }, { revert: true });
      }
    });
    list.mockRejectedValueOnce(forbidden());
    get.mockRejectedValueOnce(forbidden());
    refocusWindow();
    await waitFor(() => expect(cancelled).toBe(true));
    unsubscribe();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(DENIED));
    expect(cached(queryClient)).not.toContain(ACTOR);
  });

  it.each([
    ['FORBIDDEN con 503 no se reintenta', 'FORBIDDEN', 2],
    ['control: un 503 sin FORBIDDEN sí', 'SERVICE_UNAVAILABLE', 3],
  ] as const)('%s', async (_label, code, calls) => {
    const queryClient = createTestQueryClient();
    const defaults = queryClient.getDefaultOptions();
    queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: shouldRetryQuery, retryDelay: 1 } });
    const { api, list } = mockApi([EVENT]);
    renderAudit(api, LOG, { queryClient });
    await findTable();
    list.mockRejectedValueOnce(createMockError({ status: 503, code }));
    refocusWindow();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(calls));
    await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(code === 'FORBIDDEN' ? 1 : 0));
    expect(list).toHaveBeenCalledTimes(calls);
  });
});
