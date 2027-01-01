import { configure, fireEvent, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { createTestQueryClient, renderWithQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, SessionProvider, useSession, type Session } from '@/shared/auth';
import { RbacApiProvider, RolesPage, type AuthorizationContext, type RbacApi } from '..';
import { MOCK_OTHER_TENANT_ID, MOCK_TENANT_ID, createMockRbacApi, type MockRbacApiOptions } from '../mocks';
import { installSimulatedClock, setupUser } from '@/test/simulated-clock';

/**
 * Las consultas por rol no calculan los estilos de toda la página: son varias veces más rápidas, y con el equipo cargado estos tests
 * superaban los 5 s. Solo afecta a los archivos que importan este.
 */
configure({ defaultHidden: true });
installSimulatedClock();

export function mockApi(options: Partial<MockRbacApiOptions> = {}) {
  const api = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, ...options });
  jest.spyOn(api, 'listRoles');
  jest.spyOn(api, 'createRole');
  jest.spyOn(api, 'updateRole');
  return api;
}

export function withPermissions(api: RbacApi, scope: AuthorizationContext['scope'], permissions: string[]) {
  jest.spyOn(api, 'getEffectivePermissions').mockResolvedValue({
    userId: 'u-1',
    scope,
    tenantId: scope === 'platform' ? null : MOCK_TENANT_ID,
    companyIds: [],
    roles: [],
    permissions,
  });
  return api;
}

const OTHER_TENANT_SESSION: Session = { ...MOCK_SESSIONS.tenantAdmin, userId: 'otro-admin', tenantId: MOCK_OTHER_TENANT_ID };

/** Simula el cambio de identidad (otro usuario/tenant) sin desmontar la página. */
function SessionSwitcher() {
  const { signIn } = useSession();
  return (
    <button type="button" onClick={() => signIn(OTHER_TENANT_SESSION)}>
      Cambiar de tenant
    </button>
  );
}

export function renderPage(api: RbacApi, session: Session = MOCK_SESSIONS.tenantAdmin) {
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

export async function openCreate(user: ReturnType<typeof setupUser>) {
  await user.click(await screen.findByRole('button', { name: 'Nuevo rol' }));
  return screen.getByRole('region', { name: 'Nuevo rol' });
}

export async function openEdit(user: ReturnType<typeof setupUser>, roleName: string) {
  await user.click(await screen.findByRole('button', { name: `Editar rol ${roleName}` }));
  return screen.getByRole('region', { name: `Editar rol «${roleName}»` });
}

export const nameInput = (form: HTMLElement) => within(form).getByLabelText(/Nombre/);
export const descriptionInput = (form: HTMLElement) => within(form).getByLabelText('Descripción');

/** Sustituye el valor en un solo paso: cada pulsación vuelve a pintar la página, y con el equipo cargado los tests superaban los 5 s. */
export const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
