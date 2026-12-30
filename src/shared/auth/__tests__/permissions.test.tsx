import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createQueryWrapper, createTestQueryClient } from '@/shared/api/query/testing';
import {
  Can,
  EffectivePermissionsSourceContext,
  hasPermission,
  usePermission,
  usePermissionScope,
  type EffectivePermissions,
  type GrantedPermissions,
  type PermissionRequirement,
} from '@/shared/auth';

const KEY = ['test-effective'];

function tenant(...permissions: string[]): GrantedPermissions {
  return { scope: 'tenant', permissions };
}

function setup(queryFn: (() => Promise<GrantedPermissions>) | null) {
  const queryClient = createTestQueryClient();
  const QueryWrapper = createQueryWrapper(queryClient);
  const source = queryFn ? { queryKey: KEY, queryFn } : null;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryWrapper>
      <EffectivePermissionsSourceContext.Provider value={source}>{children}</EffectivePermissionsSourceContext.Provider>
    </QueryWrapper>
  );
  return { queryClient, wrapper };
}

const never = () => new Promise<GrantedPermissions>(() => undefined);
const fails = () => Promise.reject(new Error('sin red'));

describe('hasPermission', () => {
  const success = (scope: GrantedPermissions['scope'], ...permissions: string[]): EffectivePermissions => ({
    status: 'success',
    scope,
    permissions,
  });

  it.each<[string, PermissionRequirement, 'all' | 'any' | undefined, boolean]>([
    ['clave poseída', 'roles:read', undefined, true],
    ['clave no poseída', 'roles:delete', undefined, false],
    ['all por defecto con todas', ['roles:read', 'roles:update'], undefined, true],
    ['all por defecto si falta una', ['roles:read', 'roles:delete'], undefined, false],
    ['any con una', ['roles:delete', 'roles:read'], 'any', true],
    ['any sin ninguna', ['roles:delete', 'roles:create'], 'any', false],
    ['lista vacía (all)', [], 'all', false],
    ['lista vacía (any)', [], 'any', false],
    ['null', null, undefined, false],
    ['null dentro de all', ['roles:read', null], 'all', false],
    ['null dentro de any', [null, 'roles:read'], 'any', true],
    ['cadena vacía', '', undefined, false],
    ['prefijo de una clave poseída', 'roles:rea', undefined, false],
  ])('%s', (_label, requirement, mode, expected) => {
    expect(hasPermission(success('tenant', 'roles:read', 'roles:update'), requirement, mode)).toBe(expected);
  });

  it('no confunde roles:read con platform-roles:read y cada clave solo cuenta en su ámbito', () => {
    expect(hasPermission(success('platform', 'platform-roles:read'), 'platform-roles:read')).toBe(true);
    expect(hasPermission(success('platform', 'platform-roles:read'), 'roles:read')).toBe(false);
    expect(hasPermission(success('tenant', 'roles:read'), 'platform-roles:read')).toBe(false);
    // Aunque la respuesta trajera claves de otro ámbito.
    expect(hasPermission(success('tenant', 'platform-roles:read'), 'platform-roles:read')).toBe(false);
    expect(hasPermission(success('self', 'platform-roles:read'), 'platform-roles:read')).toBe(false);
    expect(hasPermission(success('platform', 'roles:read'), 'roles:read')).toBe(false);
    expect(hasPermission(success('self', 'profile:read'), 'profile:read')).toBe(true);
  });

  it('una respuesta mal formada no concede nada', () => {
    for (const permissions of [undefined, null, 'roles:read', { 'roles:read': true }]) {
      const malformed = { status: 'success', scope: 'tenant', permissions } as unknown as EffectivePermissions;
      expect(hasPermission(malformed, 'roles:read')).toBe(false);
    }
  });
});

describe('usePermission', () => {
  const useProbe = () => ({ can: usePermission('roles:read'), scope: usePermissionScope() });

  it('deniega mientras carga y concede al resolver', async () => {
    const { wrapper } = setup(() => Promise.resolve(tenant('roles:read')));
    const { result } = renderHook(useProbe, { wrapper });
    expect(result.current).toEqual({ can: false, scope: null });
    await waitFor(() => expect(result.current).toEqual({ can: true, scope: 'tenant' }));
  });

  it('deniega si la consulta falla', async () => {
    const { wrapper, queryClient } = setup(fails);
    const { result } = renderHook(useProbe, { wrapper });
    await waitFor(() => expect(queryClient.getQueryState(KEY)?.status).toBe('error'));
    expect(result.current).toEqual({ can: false, scope: null });
  });

  it('si falla una recarga deja de conceder aunque haya datos previos', async () => {
    const queryFn = jest.fn(() => Promise.resolve(tenant('roles:read')));
    const { wrapper, queryClient } = setup(queryFn);
    const { result } = renderHook(useProbe, { wrapper });
    await waitFor(() => expect(result.current.can).toBe(true));

    queryFn.mockImplementation(fails);
    await act(() => queryClient.invalidateQueries({ queryKey: KEY }));

    await waitFor(() => expect(result.current).toEqual({ can: false, scope: null }));
    expect(queryClient.getQueryData(KEY)).toEqual(tenant('roles:read'));
  });

  it('sin fuente deniega y no consulta nada', () => {
    const { wrapper } = setup(null);
    const { result } = renderHook(useProbe, { wrapper });
    expect(result.current).toEqual({ can: false, scope: null });
  });

  it('montar más comprobaciones no repite la petición, ni resuelta ni fallida', async () => {
    for (const outcome of [() => Promise.resolve(tenant('roles:read')), fails]) {
      const queryFn = jest.fn(outcome);
      const { wrapper, queryClient } = setup(queryFn);
      const view = render(<Can permission="roles:read">uno</Can>, { wrapper });
      await waitFor(() => expect(queryClient.getQueryState(KEY)?.status).not.toBe('pending'));
      view.rerender(
        <>
          <Can permission="roles:read">uno</Can>
          <Can permission="roles:read">dos</Can>
        </>,
      );
      await act(async () => undefined);
      expect(queryFn).toHaveBeenCalledTimes(1);
      view.unmount();
    }
  });
});

describe('<Can>', () => {
  const REASON = 'No tienes permiso para eliminar roles.';

  it('ocultar: muestra la acción solo con permiso y el fallback sin él', async () => {
    const { wrapper } = setup(() => Promise.resolve(tenant('roles:read')));
    render(
      <>
        <Can permission="roles:read">
          <button>Ver</button>
        </Can>
        <Can permission="roles:delete">
          <button>Eliminar</button>
        </Can>
        <Can permission={['roles:delete', 'roles:read']} mode="any" fallback="nada">
          <button>Cualquiera</button>
        </Can>
        <Can permission={['roles:delete', 'roles:read']} fallback={<p>Falta un permiso</p>}>
          <button>Todas</button>
        </Can>
      </>,
      { wrapper },
    );
    expect(await screen.findByRole('button', { name: 'Ver' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cualquiera' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Eliminar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Todas' })).not.toBeInTheDocument();
    expect(screen.getByText('Falta un permiso')).toBeInTheDocument();
  });

  function renderDisable(queryFn: () => Promise<GrantedPermissions>) {
    const onClick = jest.fn();
    const { wrapper } = setup(queryFn);
    render(
      <>
        <p id="ayuda">Acción irreversible.</p>
        <Can permission="roles:delete" whenDenied="disable" reason={REASON}>
          <button aria-describedby="ayuda" onClick={onClick}>
            Eliminar
          </button>
        </Can>
      </>,
      { wrapper },
    );
    return { onClick, user: userEvent.setup(), button: () => screen.getByRole('button', { name: 'Eliminar' }) };
  }

  it('deshabilitar: con permiso el control queda intacto y sin motivo', async () => {
    const { button, onClick, user } = renderDisable(() => Promise.resolve(tenant('roles:delete')));
    await waitFor(() => expect(button()).toBeEnabled());
    expect(button()).toHaveAccessibleDescription('Acción irreversible.');
    expect(screen.queryByText(REASON)).not.toBeInTheDocument();
    await user.click(button());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['sin permiso', () => Promise.resolve(tenant('roles:read')), REASON],
    ['cargando', never, 'Comprobando tus permisos…'],
    ['con error', fails, 'No pudimos verificar tus permisos.'],
  ])('deshabilitar %s: no se puede pulsar y el motivo es accesible', async (_label, queryFn, reason) => {
    const { button, onClick, user } = renderDisable(queryFn);
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(button()).toBeDisabled();
    expect(button()).toHaveAccessibleDescription(`Acción irreversible. ${reason}`);
    await user.click(button());
    expect(onClick).not.toHaveBeenCalled();
  });

  it.each([
    ['cargando', never],
    ['con error', fails],
  ])('ocultar %s: la acción no aparece', async (_label, queryFn) => {
    const { wrapper, queryClient } = setup(queryFn);
    render(<Can permission="roles:read">secreto</Can>, { wrapper });
    if (queryFn === fails) {
      await waitFor(() => expect(queryClient.getQueryState(KEY)?.status).toBe('error'));
    }
    expect(screen.queryByText('secreto')).not.toBeInTheDocument();
  });
});
