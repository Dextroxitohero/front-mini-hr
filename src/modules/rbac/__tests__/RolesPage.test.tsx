import { screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider, type Session } from '@/shared/auth';
import { RbacApiProvider, RolesPage, type RbacApi } from '..';
import { MOCK_TENANT_ROLES, createMockRbacApi, type MockRbacApiOptions } from '../mocks';
import { installSimulatedClock, setupUser } from '@/test/simulated-clock';

installSimulatedClock();

function renderRolesPage(api: RbacApi, session: Session | null = MOCK_SESSIONS.tenantAdmin) {
  return {
    user: setupUser(),
    ...renderWithQueryClient(
      <SessionProvider initialSession={session}>
        <RbacApiProvider api={api}>
          <MemoryRouter>
            <RolesPage />
          </MemoryRouter>
        </RbacApiProvider>
      </SessionProvider>,
    ),
  };
}

function mockApi(options: Partial<MockRbacApiOptions> = {}) {
  const api = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, ...options });
  jest.spyOn(api, 'listRoles');
  return api;
}

describe('RolesPage', () => {
  it('éxito: muestra roles del tenant con columnas y distingue los de sistema', async () => {
    renderRolesPage(mockApi());

    expect(screen.getByRole('heading', { level: 1, name: 'Roles' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Roles de sistema y personalizados' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual(['Nombre', 'Descripción', 'Tipo', 'Ámbito', 'Nº de permisos', 'Permisos', 'Acciones']);

    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]!.textContent)).toEqual([
      'Administrador',
      'Empleado',
      'Nómina',
      'Supervisor de sede',
    ]);
    expect(screen.queryByText('Auditor externo')).not.toBeInTheDocument();

    const admin = rows[0]!;
    expect(within(admin).getByText('Sistema').closest('[data-role-type]')).toHaveAttribute('data-role-type', 'system');
    expect(admin).toHaveTextContent('(protegido: no se puede editar ni eliminar)');
    expect(within(admin).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      'Administrador',
      'Administra el tenant: usuarios, roles y configuración.',
      'Sistema (protegido: no se puede editar ni eliminar)',
      'Tenant',
      '13',
      'Ver permisos',
      'ProtegidoSin acciones: Los roles de sistema no se pueden editar ni eliminar.',
    ]);

    const payroll = rows[2]!;
    expect(within(payroll).getByText('Personalizado').closest('[data-role-type]')).toHaveAttribute('data-role-type', 'custom');
    expect(payroll).not.toHaveTextContent('protegido');
    expect(within(payroll).getByText('Sin descripción')).toBeInTheDocument();
  });

  it('SuperAdmin ve solo roles de plataforma', async () => {
    renderRolesPage(createMockRbacApi({ session: MOCK_SESSIONS.superadmin }), MOCK_SESSIONS.superadmin);

    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('SuperAdmin');
    expect(rows[0]).toHaveTextContent('Plataforma');
    expect(screen.queryByText('Administrador')).not.toBeInTheDocument();
  });

  it('carga: muestra estado de carga mientras resuelve permisos y roles', async () => {
    renderRolesPage(mockApi({ latencyMs: 200 }));

    expect(screen.getByRole('status')).toHaveTextContent('Cargando permisos…');
    expect(await screen.findByText('Cargando roles de sistema y personalizados…')).toBeInTheDocument();
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('vacío: sin roles en el ámbito', async () => {
    renderRolesPage(mockApi({ roles: [] }));

    expect(await screen.findByText('No hay roles para mostrar')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('error: muestra mensaje seguro, folio requestId y reintenta', async () => {
    const api = mockApi({
      failures: { listRoles: { status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-roles-503' } },
    });
    const { user } = renderRolesPage(api);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('El servicio no está disponible.');
    expect(within(alert).getByText('req-roles-503')).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(api.listRoles).toHaveBeenCalledTimes(2);
  });

  it('error al obtener permisos efectivos: folio y reintento', async () => {
    const api = mockApi({
      failures: { getEffectivePermissions: { status: 500, code: 'INTERNAL_ERROR', requestId: 'req-eff-500' } },
    });
    jest.spyOn(api, 'getEffectivePermissions');
    const { user } = renderRolesPage(api);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos verificar tus permisos');
    expect(alert).toHaveTextContent('req-eff-500');
    expect(api.listRoles).not.toHaveBeenCalled();

    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(api.getEffectivePermissions).toHaveBeenCalledTimes(2);
  });

  it('sin permiso roles:read: acceso restringido y no pide la lista', async () => {
    const api = createMockRbacApi({ session: MOCK_SESSIONS.employee });
    jest.spyOn(api, 'listRoles');
    renderRolesPage(api, MOCK_SESSIONS.employee);

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(screen.getByRole('alert')).toHaveTextContent('No tienes permiso para ver los roles.');
    expect(api.listRoles).not.toHaveBeenCalled();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it.each([
    ['platform', ['roles:read', 'permissions:read']],
    ['tenant', ['platform-roles:read', 'platform-permissions:read']],
  ] as const)('contexto %s con claves de otro ámbito %j: acceso restringido y no pide la lista', async (scope, permissions) => {
    const api = mockApi();
    jest.spyOn(api, 'getEffectivePermissions').mockResolvedValue({
      userId: 'u-1',
      scope,
      tenantId: scope === 'platform' ? null : 'mock-tenant',
      companyIds: [],
      roles: [],
      permissions: [...permissions],
    });
    renderRolesPage(api);

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(api.listRoles).not.toHaveBeenCalled();
  });

  it('SuperAdmin en plataforma con platform-roles:read ve la tabla', async () => {
    const api = createMockRbacApi({ session: MOCK_SESSIONS.superadmin });
    jest.spyOn(api, 'listRoles');
    renderRolesPage(api, MOCK_SESSIONS.superadmin);

    expect(await screen.findByRole('table')).toHaveTextContent('SuperAdmin');
    expect(api.listRoles).toHaveBeenCalled();
  });

  it('si el backend responde 403 aunque la UI crea tener permiso, muestra acceso restringido', async () => {
    renderRolesPage(mockApi({ failures: { listRoles: { status: 403, code: 'FORBIDDEN' } } }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  describe('paginación por cursor', () => {
    const manyRoles = Array.from({ length: 3 }, (_, index) => ({
      ...MOCK_TENANT_ROLES[2]!,
      id: `role-${String(index).padStart(2, '0')}`,
      name: `Rol ${String(index).padStart(2, '0')}`,
    }));

    it('"Cargar más" pide la siguiente página con el cursor', async () => {
      // Páginas de 2: pintar las 20 filas reales es lo que más tarda.
      const server = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, roles: manyRoles });
      const api = mockApi();
      jest.mocked(api.listRoles).mockImplementation((params, options) => server.listRoles({ ...params, limit: 2 }, options));
      const { user } = renderRolesPage(api);

      const table = await screen.findByRole('table');
      expect(within(table).getAllByRole('row')).toHaveLength(3);

      await user.click(screen.getByRole('button', { name: 'Cargar más' }));

      expect(await screen.findByText('Rol 02')).toBeInTheDocument();
      expect(within(table).getAllByRole('row')).toHaveLength(4);
      expect(api.listRoles).toHaveBeenLastCalledWith(
        { sort: 'name', cursor: 'mock-cursor:2', limit: 20 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
    });

    it('un error en la siguiente página conserva las filas y muestra folio', async () => {
      const healthy = mockApi();
      jest.mocked(healthy.listRoles).mockResolvedValue({
        items: manyRoles.slice(0, 2),
        page: { limit: 20, nextCursor: 'mock-cursor:2', hasMore: true },
      });
      const failing = createMockRbacApi({
        session: MOCK_SESSIONS.tenantAdmin,
        failures: { listRoles: { status: 502, code: 'UPSTREAM_ERROR', requestId: 'req-next-502' } },
      });
      const api: RbacApi = {
        ...healthy,
        listRoles: (params, options) => (params?.cursor ? failing : healthy).listRoles(params, options),
      };
      const { user } = renderRolesPage(api);

      await screen.findByRole('table');
      await user.click(screen.getByRole('button', { name: 'Cargar más' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('No pudimos cargar más roles');
      expect(alert).toHaveTextContent('req-next-502');
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
      expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();

      await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
      expect(await screen.findAllByText('No pudimos cargar más roles')).toHaveLength(1);
    });
  });
});
