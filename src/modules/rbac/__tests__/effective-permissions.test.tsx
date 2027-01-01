import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { renderWithQueryClient } from '@/shared/api/query/testing';
import { Can, MOCK_SESSIONS, SessionProvider, useSession, type Session } from '@/shared/auth';
import { RbacApiProvider, RolesPage, effectivePermissionsKey, useRbacPermissionKeys, type AuthorizationContext, type RbacApi } from '..';
import { createMockRbacApi, deriveAuthorizationContext } from '../mocks';

const { tenantAdmin, superadmin, employee } = MOCK_SESSIONS;
const OTHER_ADMIN: Session = { ...tenantAdmin, userId: 'mock-other-admin' };

function KeysProbe() {
  return <output>{JSON.stringify(useRbacPermissionKeys())}</output>;
}

function SwitchSession({ to }: { to: Session }) {
  const { signIn } = useSession();
  return <button onClick={() => signIn(to)}>Cambiar de sesión</button>;
}

function renderCan(api: RbacApi, session: Session, next: Session = session) {
  return renderWithQueryClient(
    <SessionProvider initialSession={session}>
      <SwitchSession to={next} />
      <RbacApiProvider api={api}>
        <KeysProbe />
        <Can permission="roles:create">Crear rol</Can>
        <Can permission="platform-roles:read">Roles de plataforma</Can>
      </RbacApiProvider>
    </SessionProvider>,
  );
}

const keys = () => JSON.parse(screen.getByRole('status').textContent!) as Record<string, string | null>;

describe('permisos efectivos del módulo en usePermission/<Can> (FE-05-005)', () => {
  it('tenant: concede las claves del mock y resuelve las del ámbito', async () => {
    renderCan(createMockRbacApi({ session: tenantAdmin }), tenantAdmin);
    expect(Object.values(keys()).every((key) => key === null)).toBe(true);
    expect(await screen.findByText('Crear rol')).toBeInTheDocument();
    expect(screen.queryByText('Roles de plataforma')).not.toBeInTheDocument();
    expect(keys()).toMatchObject({ rolesRead: 'roles:read', permissionsRead: 'permissions:read', rolesCreate: 'roles:create' });
  });

  it('plataforma: solo claves platform-*; las que §11 no define son null', async () => {
    renderCan(createMockRbacApi({ session: superadmin }), superadmin);
    expect(await screen.findByText('Roles de plataforma')).toBeInTheDocument();
    expect(screen.queryByText('Crear rol')).not.toBeInTheDocument();
    expect(keys()).toEqual({
      auditRead: 'platform-audit:read',
      rolesRead: 'platform-roles:read',
      permissionsRead: 'platform-permissions:read',
      rolesCreate: null,
      rolesUpdate: null,
      rolesDelete: null,
      roleAssignmentsRead: null,
      roleAssignmentsCreate: null,
      roleAssignmentsDelete: null,
    });
  });

  it('empleado: ninguna acción', async () => {
    renderCan(createMockRbacApi({ session: employee }), employee);
    await waitFor(() => expect(keys().rolesRead).toBe('roles:read'));
    expect(screen.queryByText('Crear rol')).not.toBeInTheDocument();
  });

  it('al cambiar la identidad no se reutilizan los permisos anteriores, ni con el mismo QueryClient', async () => {
    const api = createMockRbacApi({ session: tenantAdmin });
    let resolveNext!: (context: AuthorizationContext) => void;
    const load = jest.spyOn(api, 'getEffectivePermissions');
    renderCan(api, tenantAdmin, OTHER_ADMIN);
    expect(await screen.findByText('Crear rol')).toBeInTheDocument();

    load.mockImplementation(() => new Promise((resolve) => (resolveNext = resolve)));
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar de sesión' }));

    // La nueva respuesta aún no llega: sin permiso.
    expect(screen.queryByText('Crear rol')).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => resolveNext({ ...deriveAuthorizationContext(tenantAdmin), permissions: ['roles:read'] }));
    await waitFor(() => expect(keys().rolesRead).toBe('roles:read'));
    expect(screen.queryByText('Crear rol')).not.toBeInTheDocument();
  });

  it('RolesPage: si falla la recarga de permisos, desaparecen las acciones ya mostradas', async () => {
    const api = createMockRbacApi({ session: tenantAdmin });
    const { queryClient } = renderWithQueryClient(
      <SessionProvider initialSession={tenantAdmin}>
        <RbacApiProvider api={api}>
          <MemoryRouter>
            <RolesPage />
          </MemoryRouter>
        </RbacApiProvider>
      </SessionProvider>,
    );
    expect(await screen.findByRole('button', { name: 'Eliminar rol Nómina' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nuevo rol' })).toBeInTheDocument();

    jest.spyOn(api, 'getEffectivePermissions').mockRejectedValue(new Error('sin red'));
    await act(() => queryClient.invalidateQueries({ queryKey: effectivePermissionsKey }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos verificar tus permisos');
    expect(screen.queryByRole('button', { name: 'Nuevo rol' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Eliminar rol/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('RolesPage: una respuesta null deniega el acceso y muestra el error sin romper la pantalla', async () => {
    const api = createMockRbacApi({ session: tenantAdmin });
    jest.spyOn(api, 'getEffectivePermissions').mockResolvedValue(null as unknown as AuthorizationContext);
    renderWithQueryClient(
      <SessionProvider initialSession={tenantAdmin}>
        <RbacApiProvider api={api}>
          <MemoryRouter>
            <RolesPage />
          </MemoryRouter>
        </RbacApiProvider>
      </SessionProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos verificar tus permisos');
    expect(screen.queryByText(/No tienes permiso/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
