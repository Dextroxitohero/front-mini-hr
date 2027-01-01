import { act, screen, within } from '@testing-library/react';
import { provideRbacApi } from '@/app/__tests__/render-app-routes';
import { createMockError, createMockRbacApi, deriveAuthorizationContext } from '@/modules/rbac/mocks';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';
import { ACTOR, DENIED, EVENT, LOG, SESSION, findTable, main, mockApi, pageOf, renderAudit } from './helpers';

const contextOf = (session: Session, permissions: readonly string[]) => ({
  ...deriveAuthorizationContext(session),
  permissions: [...permissions],
});

function provideEffective(respond: (session: Session) => Promise<ReturnType<typeof contextOf>>) {
  const effective = jest.fn(respond);
  provideRbacApi((session) => ({ ...createMockRbacApi({ session }), getEffectivePermissions: () => effective(session!) }));
  return effective;
}

/** Lo que depende de los permisos en la página del historial de roles. */
function visible() {
  const menu = within(screen.getByRole('navigation', { name: /^Navegación de/ }));
  return {
    menu: menu.queryByRole('link', { name: 'Auditoría' }) !== null,
    log: screen.queryByRole('table', { name: 'Eventos de auditoría' }) !== null,
    history: screen.queryByRole('navigation', { name: 'Historial de roles' }) !== null,
    exportButton: screen.queryByRole('button', { name: 'Exportar CSV' }) !== null,
  };
}
const NOTHING = { menu: false, log: false, history: false, exportButton: false };
const READ_ONLY = { menu: true, log: true, history: true, exportButton: false };
const ALL = { ...READ_ONLY, exportButton: true };

describe.each([
  ['tenant', LOG, SESSION, 'audit', 'platform-audit'],
  ['plataforma', '/admin/auditoria', MOCK_SESSIONS.superadmin, 'platform-audit', 'audit'],
] as const)('%s', (_scope, log, session, own, other) => {
  function setup() {
    const { api, list } = mockApi([{ ...EVENT, tenantId: session.tenantId }], session);
    return { list, ...renderAudit(api, `${log}?resourceType=role`, { session }) };
  }

  it.each([
    ['ninguno', [], NOTHING],
    [`${own}:read`, [`${own}:read`], READ_ONLY],
    [`${own}:export`, [`${own}:export`], NOTHING],
    [`${own}:read y ${own}:export`, [`${own}:read`, `${own}:export`], ALL],
    [`${other}:read y ${other}:export`, [`${other}:read`, `${other}:export`], NOTHING],
    [`${own}:read y ${other}:export`, [`${own}:read`, `${other}:export`], READ_ONLY],
    [`${other}:read y ${own}:export`, [`${other}:read`, `${own}:export`], NOTHING],
  ])('permisos: %s', async (_label, permissions, expected) => {
    provideEffective(async (current) => contextOf(current, permissions));
    const { list } = setup();
    if (expected.log) {
      await findTable();
    } else {
      expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    }
    expect(visible()).toEqual(expected);
    expect(list).toHaveBeenCalledTimes(expected.log ? 1 : 0);
  });

  it('pendientes: nada hasta que llegan', async () => {
    let arrive!: () => void;
    provideEffective((current) => new Promise((resolve) => (arrive = () => resolve(contextOf(current, [`${own}:read`, `${own}:export`])))));
    const { list } = setup();
    expect(await screen.findByText('Cargando permisos…')).toBeInTheDocument();
    expect(visible()).toEqual(NOTHING);
    expect(list).not.toHaveBeenCalled();
    await act(async () => arrive());
    await findTable();
    expect(visible()).toEqual(ALL);
  });

  it('con error: nada, y «Reintentar» muestra lo que toque', async () => {
    const effective = provideEffective(async (current) => contextOf(current, [`${own}:read`]));
    effective.mockRejectedValueOnce(createMockError({ status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-permisos' }));
    const { user, list } = setup();
    expect(await screen.findByRole('alert')).toHaveTextContent('req-permisos');
    expect(visible()).toEqual(NOTHING);
    expect(list).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await findTable();
    expect(visible()).toEqual(READ_ONLY);
  });
});

describe('cambio de identidad', () => {
  const OTHER: Session = { ...SESSION, userId: 'otro', tenantId: 'mock-other-tenant' };
  const NEW_ACTOR = 'actor-de-la-otra-sesion';

  /** La primera identidad puede todo; los permisos de la segunda llegan con `arrive`. */
  async function switchSession(permissions: string[], before?: (view: ReturnType<typeof renderAudit>) => Promise<unknown>) {
    let arrive!: () => void;
    provideEffective((current) =>
      current.userId === OTHER.userId
        ? new Promise((resolve) => (arrive = () => resolve(contextOf(current, permissions))))
        : Promise.resolve(contextOf(current, ['audit:read', 'audit:export'])),
    );
    let signIn!: (session: Session) => void;
    function Controls() {
      signIn = useSession().signIn;
      return null;
    }
    const { api, list } = mockApi([EVENT]);
    const exportEvents = jest.spyOn(api, 'exportEvents');
    const view = renderAudit(api, `${LOG}?resourceType=role`, { extra: <Controls /> });
    await findTable();
    expect(visible()).toEqual(ALL);
    await before?.(view);

    list.mockClear();
    list.mockResolvedValue(pageOf([{ ...EVENT, tenantId: OTHER.tenantId, actor: { type: 'user', id: NEW_ACTOR } }]));
    act(() => signIn(OTHER));
    expect(await screen.findByText('Cargando permisos…')).toBeInTheDocument();
    expect(visible()).toEqual(NOTHING);
    expect(screen.queryByText(ACTOR)).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
    await act(async () => arrive());
    return { list, exportEvents };
  }

  it.each([
    ['sin permisos', [], NOTHING],
    ['con la lectura', ['audit:read'], READ_ONLY],
    ['con lectura y exportación', ['audit:read', 'audit:export'], ALL],
  ])('otra sesión %s: nada de la anterior mientras carga, y después solo lo suyo', async (_label, permissions, expected) => {
    const { list } = await switchSession(permissions);
    if (expected.log) {
      expect(await main().findByText(NEW_ACTOR)).toBeInTheDocument();
    } else {
      expect(await screen.findByRole('alert')).toHaveTextContent(DENIED);
    }
    expect(visible()).toEqual(expected);
    expect(screen.queryByText(ACTOR)).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(expected.log ? 1 : 0);
  });

  it('con la confirmación de exportar abierta: se cierra sin exportar', async () => {
    const { exportEvents } = await switchSession(['audit:read', 'audit:export'], async ({ user }) => {
      await user.click(screen.getByRole('button', { name: 'Exportar CSV' }));
      await screen.findByRole('alertdialog');
    });
    await main().findByText(NEW_ACTOR);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(exportEvents).not.toHaveBeenCalled();
  });
});
