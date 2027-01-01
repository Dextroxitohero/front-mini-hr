import { screen, waitFor, within } from '@testing-library/react';
import { useNavigate } from 'react-router';
import { provideRbacApi, renderAppRoutes } from '@/app/__tests__/render-app-routes';
import { EVENT, findTable, forbidden, mockApi, renderAudit, rows, unauthenticated, unavailable } from '@/modules/audit/__tests__/helpers';
import { MOCK_SESSIONS, type Session } from '@/shared/auth';
import { roleHistoryPath } from '..';
import { createMockRbacApi, deriveAuthorizationContext } from '../mocks';
import { installSimulatedClock, setupUser } from '@/test/simulated-clock';


installSimulatedClock();

const { tenantAdmin: TENANT, superadmin: PLATFORM } = MOCK_SESSIONS;
const OLD_PATH = '/app/roles/auditoria';
const HISTORY = '/app/auditoria?resourceType=role';

const renderRoles = (options: Parameters<typeof renderAppRoutes>[0]) => ({ ...renderAppRoutes(options), user: setupUser() });

/** Sin `permissions`, los del mock. */
function provide(permissions?: string[]) {
  provideRbacApi((session) => {
    const api = createMockRbacApi({ session });
    if (permissions) {
      jest.spyOn(api, 'getEffectivePermissions').mockResolvedValue({ ...deriveAuthorizationContext(session!), permissions });
    }
    return api;
  });
}

/** Lleva a la dirección antigua como lo haría un enlace guardado, y vuelve como el navegador. */
function Browser() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => void navigate(OLD_PATH)}>
        Abrir dirección antigua
      </button>
      <button type="button" onClick={() => void navigate(-1)}>
        Atrás
      </button>
    </>
  );
}

const main = () => within(screen.getByRole('main'));

describe('enlaces al historial', () => {
  it('el id del rol se codifica en la dirección', () => {
    expect(roleHistoryPath('tenant', 'a/b&c=d')).toBe('/app/auditoria?resourceType=role&resourceId=a%2Fb%26c%3Dd');
  });

  // El primero, porque es ligero: el primer test de cada archivo paga además el arranque.
  it.each([
    ['tenant', TENANT, '/app'],
    ['plataforma', PLATFORM, '/admin'],
  ] as const)('%s: sin un rol abierto solo está «Ver auditoría», que abre el visor de todos los roles', async (_scope, session, base) => {
    provide();
    renderAppRoutes({ initialPath: `${base}/roles`, session });
    expect(await main().findByRole('link', { name: 'Ver auditoría' })).toHaveAttribute('href', `${base}/auditoria?resourceType=role`);
    expect(main().queryByRole('link', { name: 'Historial' })).not.toBeInTheDocument();
  });

  it.each<[string, Session, string, string, string]>([
    ['tenant', TENANT, '/app', 'Nómina', 'role-tenant-payroll'],
    ['plataforma', PLATFORM, '/admin', 'SuperAdmin', 'role-platform-superadmin'],
  ])('%s: «Historial» del detalle abre el visor filtrado por ese rol', async (_scope, session, base, name, roleId) => {
    provide();
    const own = { ...EVENT, tenantId: session.tenantId, resourceId: roleId };
    const { api, list } = mockApi([own, { ...own, id: 'evt-2', resourceId: 'otro-rol' }], session);
    const { user, location } = renderAudit(api, `${base}/roles`, { session });
    await user.click(await main().findByRole('button', { name: new RegExp(`permisos.*${name}`, 'i') }));
    const panel = await screen.findByRole('region', { name: `Permisos del rol «${name}»` });
    await user.click(within(panel).getByRole('link', { name: 'Historial' }));

    expect(location.current).toMatchObject({ pathname: `${base}/auditoria`, search: `?resourceType=role&resourceId=${roleId}` });
    expect(rows(await findTable())).toHaveLength(1);
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ resourceType: 'role', resourceId: roleId, limit: 20 }, expect.anything());
    expect(main().getByLabelText('Recurso (id)')).toHaveValue(roleId);
  });

  it('«Ver auditoría» no puede descartar permisos sin guardar: se oculta mientras se editan', async () => {
    provide();
    const { user } = renderRoles({ initialPath: '/app/roles', session: TENANT });
    await user.click(await main().findByRole('button', { name: /permisos.*Nómina/i }));
    const panel = await screen.findByRole('region', { name: 'Permisos del rol «Nómina»' });
    await user.click((await within(panel).findAllByRole('checkbox')).find((box) => !(box as HTMLInputElement).disabled)!);
    expect(within(panel).getByRole('button', { name: 'Guardar permisos' })).toBeEnabled();
    expect(main().queryByRole('link')).not.toBeInTheDocument();
  });

  it('«Ver auditoría» vuelve al cerrar la edición, y abre el visor', async () => {
    provide();
    const { user, location } = renderRoles({ initialPath: '/app/roles', session: TENANT });
    await user.click(await main().findByRole('button', { name: /permisos.*Nómina/i }));
    const panel = await screen.findByRole('region', { name: 'Permisos del rol «Nómina»' });
    await user.click(await within(panel).findByRole('button', { name: 'Cancelar' }));
    await user.click(main().getByRole('link', { name: 'Ver auditoría' }));
    expect(location.current?.pathname).toBe('/app/auditoria');
  });

  it.each<[string, Session, string, RegExp, string[] | undefined]>([
    ['un rol de sistema', TENANT, '/app/roles', /permisos.*Administrador/i, undefined],
    ['sin permiso de edición', TENANT, '/app/roles', /permisos.*Nómina/i, ['roles:read', 'permissions:read', 'audit:read']],
    ['en plataforma', PLATFORM, '/admin/roles', /permisos.*SuperAdmin/i, undefined],
  ])('en solo lectura (%s) «Ver auditoría» sigue disponible', async (_label, session, path, name, permissions) => {
    provide(permissions);
    const { user } = renderRoles({ initialPath: path, session });
    await user.click(await main().findByRole('button', { name }));
    await screen.findByRole('region', { name: /^Permisos del rol/ });
    expect(main().getByRole('link', { name: 'Ver auditoría' })).toBeInTheDocument();
  });

  it.each<[string, Session, string, string[]]>([
    ['tenant', TENANT, '/app/roles', ['roles:read', 'permissions:read', 'audit:export', 'platform-audit:read']],
    ['plataforma', PLATFORM, '/admin/roles', ['platform-roles:read', 'platform-permissions:read', 'audit:read']],
  ])('%s: sin el permiso de lectura de su ámbito no aparecen', async (_scope, session, path, permissions) => {
    provide(permissions);
    const { user } = renderRoles({ initialPath: path, session });
    await user.click((await main().findAllByRole('button', { name: /permisos/i }))[0]!);
    await screen.findByRole('region', { name: /^Permisos del rol/ });
    expect(main().queryByRole('link')).not.toBeInTheDocument();
  });
});

describe(`${OLD_PATH} (FE-05-006)`, () => {
  it('«Atrás» vuelve a la página previa: la dirección antigua no queda en el historial del navegador', async () => {
    provide();
    const { user, location } = renderAudit(mockApi([EVENT]).api, '/app/empleados', { extra: <Browser /> });
    await user.click(screen.getByRole('button', { name: 'Abrir dirección antigua' }));
    await findTable();
    expect(location.current?.pathname).toBe('/app/auditoria');

    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    await waitFor(() => expect(location.current?.pathname).toBe('/app/empleados'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Empleados' })).toBeInTheDocument();
  });

  it('redirige al historial de roles', async () => {
    provide();
    const { api, list } = mockApi([EVENT, { ...EVENT, id: 'evt-2', resourceType: 'audit-export' }]);
    const { location } = renderAudit(api, OLD_PATH);
    expect(rows(await findTable())).toHaveLength(1);
    expect(`${location.current?.pathname}${location.current?.search}`).toBe(HISTORY);
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ resourceType: 'role', limit: 20 }, expect.anything());
  });

  it('carga y vacío', async () => {
    provide();
    const { api, list } = mockApi([]);
    let respond!: () => void;
    list.mockReturnValueOnce(
      new Promise((resolve) => (respond = () => resolve({ items: [], page: { limit: 20, nextCursor: null, hasMore: false } }))),
    );
    renderAudit(api, OLD_PATH);
    expect(await screen.findByText('Cargando eventos de auditoría…')).toBeInTheDocument();
    respond();
    expect(await screen.findByText('Ningún evento coincide con los filtros')).toBeInTheDocument();
  });

  it.each([
    ['401', unauthenticated(), 'Tu sesión no es válida'],
    ['403', forbidden(), 'No tienes permiso para ver la auditoría.'],
    ['503', unavailable(), 'Servicio de auditoría no disponible'],
  ])('%s', async (_status, error, text) => {
    provide();
    const { api, list } = mockApi([EVENT]);
    list.mockRejectedValue(error);
    renderAudit(api, OLD_PATH);
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('sin audit:read: acceso restringido y no se pide nada', async () => {
    provide(['roles:read']);
    const { api, list } = mockApi([EVENT]);
    renderAudit(api, OLD_PATH);
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para ver la auditoría.');
    expect(list).not.toHaveBeenCalled();
  });

  it.each(['superadmin', 'employee'] as const)('%s no puede entrar', async (id) => {
    provide();
    const { api, list } = mockApi([EVENT]);
    renderAudit(api, OLD_PATH, { session: MOCK_SESSIONS[id] });
    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(list).not.toHaveBeenCalled();
  });
});
