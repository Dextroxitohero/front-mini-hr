import { keepPreviousData, onlineManager } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement, ReactNode } from 'react';
import { Link, MemoryRouter } from 'react-router';
import { createQueryWrapper, createTestQueryClient } from '@/shared/api/query/testing';
import { Button } from '@/shared/ui/components/button';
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

describe('estados intermedios y respuestas mal formadas (FE-05-005-FIX)', () => {
  function deferredQuery() {
    const resolvers: ((value: GrantedPermissions) => void)[] = [];
    const queryFn = jest.fn(() => new Promise<GrantedPermissions>((resolve) => resolvers.push(resolve)));
    return { queryFn, resolve: (index: number, value: GrantedPermissions) => act(async () => resolvers[index]!(value)) };
  }

  const threeCans = (
    <>
      <Can permission="roles:read">uno</Can>
      <Can permission="roles:read">dos</Can>
      <Can permission="roles:read">tres</Can>
    </>
  );

  it.each([
    ['la concede si se confirma sin cambios', tenant('roles:read'), true],
    ['deja de concederla si se retiró', tenant(), false],
  ])('M-1: invalidada sin observadores, varios <Can> piden una vez, deniegan mientras y %s', async (_label, next, granted) => {
    const { queryFn, resolve } = deferredQuery();
    const { wrapper, queryClient } = setup(queryFn);
    const first = render(<Can permission="roles:read">uno</Can>, { wrapper });
    await resolve(0, tenant('roles:read'));
    expect(await screen.findByText('uno')).toBeInTheDocument();
    first.unmount();
    await queryClient.invalidateQueries({ queryKey: KEY });
    expect(queryFn).toHaveBeenCalledTimes(1);

    const { container } = render(threeCans, { wrapper });
    expect(container).toBeEmptyDOMElement();
    await act(async () => undefined);
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(container).toBeEmptyDOMElement();

    await resolve(1, next);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    if (granted) {
      await waitFor(() => expect(container).toHaveTextContent('unodostres'));
    } else {
      expect(container).toBeEmptyDOMElement();
    }
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('M-1: usePermission también revalida al montarse solo', async () => {
    const { queryFn, resolve } = deferredQuery();
    const { wrapper, queryClient } = setup(queryFn);
    queryClient.setQueryData(KEY, tenant('roles:read'));
    await queryClient.invalidateQueries({ queryKey: KEY });
    const { result } = renderHook(() => usePermission('roles:read'), { wrapper });
    expect(result.current).toBe(false);
    expect(queryFn).toHaveBeenCalledTimes(1);
    await resolve(0, tenant('roles:read'));
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('una caché vigente se usa al montar, sin pedirla otra vez', async () => {
    const queryFn = jest.fn(never);
    const { wrapper, queryClient } = setup(queryFn);
    queryClient.setQueryData(KEY, tenant('roles:read'));
    const { container } = render(threeCans, { wrapper });
    expect(container).toHaveTextContent('unodostres');
    await act(async () => undefined);
    expect(queryFn).not.toHaveBeenCalled();
  });

  it('invalidada con el componente montado, conserva lo confirmado durante la recarga y después aplica el resultado', async () => {
    const { queryFn, resolve } = deferredQuery();
    const { wrapper, queryClient } = setup(queryFn);
    queryClient.setQueryData(KEY, tenant('roles:read'));
    const { container } = render(<Can permission="roles:read">uno</Can>, { wrapper });
    act(() => void queryClient.invalidateQueries({ queryKey: KEY }));
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    expect(container).toHaveTextContent('uno');
    await resolve(0, tenant());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it.each([
    ['sin datos', false],
    ['con datos previos', true],
  ])('tras un fallo %s, volver a montar sin otros observadores reintenta una sola vez', async (_label, withData) => {
    const queryFn = jest.fn(fails as () => Promise<GrantedPermissions>);
    const { wrapper, queryClient } = setup(queryFn);
    if (withData) {
      queryClient.setQueryData(KEY, tenant('roles:read'));
      await queryClient.invalidateQueries({ queryKey: KEY });
    }
    const first = render(threeCans, { wrapper });
    await waitFor(() => expect(queryClient.getQueryState(KEY)?.status).toBe('error'));
    expect(first.container).toBeEmptyDOMElement();
    expect(queryFn).toHaveBeenCalledTimes(1);
    first.unmount();

    queryFn.mockImplementation(() => Promise.resolve(tenant('roles:read')));
    const { container } = render(threeCans, { wrapper });
    expect(container).toBeEmptyDOMElement();
    await waitFor(() => expect(container).toHaveTextContent('unodostres'));
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  function renderIdentities(queryFnB: () => Promise<GrantedPermissions>) {
    const queryClient = createTestQueryClient();
    const QueryWrapper = createQueryWrapper(queryClient);
    const tree = (identity: 'A' | 'B') => (
      <QueryWrapper>
        <EffectivePermissionsSourceContext.Provider
          value={{
            queryKey: [...KEY, identity],
            queryFn: identity === 'A' ? () => Promise.resolve(tenant('roles:read')) : queryFnB,
          }}
        >
          <Can permission="roles:read">secreto</Can>
        </EffectivePermissionsSourceContext.Provider>
      </QueryWrapper>
    );
    return { queryClient, tree };
  }

  it('L-1: con keepPreviousData en los defaults, los permisos de A no se conceden a B', async () => {
    const { queryFn, resolve } = deferredQuery();
    const { queryClient, tree } = renderIdentities(queryFn);
    queryClient.setDefaultOptions({
      queries: { ...queryClient.getDefaultOptions().queries, placeholderData: keepPreviousData },
    });
    const view = render(tree('A'));
    expect(await screen.findByText('secreto')).toBeInTheDocument();
    view.rerender(tree('B'));
    expect(screen.queryByText('secreto')).not.toBeInTheDocument();
    await act(async () => undefined);
    expect(screen.queryByText('secreto')).not.toBeInTheDocument();
    await resolve(0, tenant('roles:read'));
    expect(await screen.findByText('secreto')).toBeInTheDocument();
  });

  it('M-1: cambiar a una identidad con la caché invalidada deniega hasta la nueva respuesta', async () => {
    const { queryFn, resolve } = deferredQuery();
    const { queryClient, tree } = renderIdentities(queryFn);
    queryClient.setQueryData([...KEY, 'B'], tenant('roles:read'));
    await queryClient.invalidateQueries({ queryKey: [...KEY, 'B'] });
    const view = render(tree('A'));
    expect(await screen.findByText('secreto')).toBeInTheDocument();
    view.rerender(tree('B'));
    expect(screen.queryByText('secreto')).not.toBeInTheDocument();
    expect(queryFn).toHaveBeenCalledTimes(1);
    await resolve(0, tenant('roles:read'));
    expect(await screen.findByText('secreto')).toBeInTheDocument();
  });

  const permissions = ['roles:read', 'platform-roles:read'];
  it.each<[string, unknown]>([
    ['L-2: scope ausente', { permissions }],
    ['L-2: scope null', { scope: null, permissions }],
    ['L-2: scope desconocido', { scope: 'company', permissions }],
    ['L-3: respuesta null', null],
    ['L-3: sin permissions', { scope: 'tenant' }],
    ['L-3: permissions null', { scope: 'tenant', permissions: null }],
    ['L-3: permissions no es un array', { scope: 'tenant', permissions: 'roles:read' }],
  ])('%s: deniega todo sin romper el render', async (_label, response) => {
    const { wrapper, queryClient } = setup(() => Promise.resolve(response as GrantedPermissions));
    const Scope = () => <output>{String(usePermissionScope())}</output>;
    render(
      <>
        <Scope />
        <Can permission="roles:read">tenant</Can>
        <Can permission="platform-roles:read">plataforma</Can>
        <Can permission="roles:read" whenDenied="disable" reason="Sin permiso.">
          <button>Editar</button>
        </Can>
      </>,
      { wrapper },
    );
    await waitFor(() => expect(queryClient.getQueryState(KEY)?.status).toBe('success'));
    expect(await screen.findByText('No pudimos verificar tus permisos.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeDisabled();
    expect(screen.queryByText('tenant')).not.toBeInTheDocument();
    expect(screen.queryByText('plataforma')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('null');
    if (response) {
      const direct = { ...response, status: 'success' } as unknown as EffectivePermissions;
      expect(hasPermission(direct, permissions, 'any')).toBe(false);
    }
  });
});

describe('sin conexión (FE-05-005-FIX2)', () => {
  afterEach(() => onlineManager.setOnline(true));

  it.each([
    ['la vuelve a conceder si se confirma', tenant('roles:read'), true],
    ['no la concede si se retiró', tenant(), false],
  ])('L-1: una recarga en pausa deniega aunque esté montado; al reconectar espera la respuesta y %s', async (_label, next, granted) => {
    let resolve!: (value: GrantedPermissions) => void;
    const queryFn = jest.fn(() => new Promise<GrantedPermissions>((done) => (resolve = done)));
    const { wrapper, queryClient } = setup(queryFn);
    queryClient.setQueryData(KEY, tenant('roles:read'));
    const { container } = render(<Can permission="roles:read">uno</Can>, { wrapper });
    expect(container).toHaveTextContent('uno');

    onlineManager.setOnline(false);
    act(() => void queryClient.invalidateQueries({ queryKey: KEY }));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(queryClient.getQueryState(KEY)?.fetchStatus).toBe('paused');
    expect(queryFn).not.toHaveBeenCalled();

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
    await act(async () => resolve(next));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    if (granted) {
      await waitFor(() => expect(container).toHaveTextContent('uno'));
    } else {
      expect(container).toBeEmptyDOMElement();
    }
  });

  it('L-1: perder la conexión sin ninguna petición pendiente no retira lo confirmado', async () => {
    const { wrapper, queryClient } = setup(never);
    queryClient.setQueryData(KEY, tenant('roles:read'));
    const { container } = render(<Can permission="roles:read">uno</Can>, { wrapper });
    act(() => onlineManager.setOnline(false));
    await act(async () => undefined);
    expect(container).toHaveTextContent('uno');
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

  it('L-4: deshabilitar un enlace con asChild lo sustituye por un botón deshabilitado, fuera del teclado', async () => {
    const onClick = jest.fn((event: { preventDefault: () => void }) => event.preventDefault());
    const user = userEvent.setup();
    const { wrapper, queryClient } = setup(() => Promise.resolve(tenant()));
    render(
      <>
        <Can permission="roles:update" whenDenied="disable" reason="Sin permiso.">
          <Button asChild onClick={onClick}>
            <a href="#editar" aria-label="Editar rol Nómina" onClick={onClick}>
              Editar
            </a>
          </Button>
        </Can>
        <button>Siguiente</button>
      </>,
      { wrapper },
    );
    expect(await screen.findByText('Sin permiso.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    const control = screen.getByRole('button', { name: 'Editar rol Nómina' });
    expect(control).toBeDisabled();
    expect(control).toHaveTextContent('Editar');
    expect(control).toHaveAccessibleDescription('Sin permiso.');
    await user.click(control);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toHaveFocus();
    expect(onClick).not.toHaveBeenCalled();

    // Con permiso, el enlace original queda intacto y operable.
    act(() => void queryClient.setQueryData(KEY, tenant('roles:update')));
    const link = await screen.findByRole('link', { name: 'Editar rol Nómina' });
    expect(link).toHaveAttribute('href', '#editar');
    await user.tab({ shift: true });
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalled();
  });

  it.each<[string, 'link' | 'button', (onClick: () => void) => ReactElement<{ disabled?: boolean }>]>([
    ['<a> suelto', 'link', (onClick) => <a href="#editar" onClick={onClick} onKeyDown={onClick}>Editar</a>],
    ['<Link> suelto', 'link', (onClick) => <Link to="/editar" onClick={onClick}>Editar</Link>],
    [
      'asChild anidado',
      'button',
      (onClick) => (
        <Button asChild>
          <Button asChild onClick={onClick}>
            <a href="#editar" aria-label="Editar" onClick={onClick}>
              <svg aria-hidden="true" />
            </a>
          </Button>
        </Button>
      ),
    ],
    [
      'asChild con el enlace más adentro',
      'button',
      (onClick) => (
        <Button asChild>
          <span>
            <b>
              <a href="#editar" onClick={onClick}>
                Editar
              </a>
            </b>
          </span>
        </Button>
      ),
    ],
  ])('L-2: deshabilitar %s no deja ningún enlace operable; con permiso queda intacto', async (_label, role, control) => {
    const onClick = jest.fn();
    const user = userEvent.setup();
    const { wrapper, queryClient } = setup(() => Promise.resolve(tenant()));
    const { container } = render(
      <MemoryRouter>
        <Can permission="roles:update" whenDenied="disable" reason="Sin permiso.">
          {control(onClick)}
        </Can>
        <button>Siguiente</button>
      </MemoryRouter>,
      { wrapper },
    );
    expect(await screen.findByText('Sin permiso.')).toBeInTheDocument();
    expect(container.querySelector('[href]')).toBeNull();
    const denied = screen.getByRole(role, { name: 'Editar' });
    expect(denied).toHaveAccessibleDescription('Sin permiso.');
    if (role === 'link') {
      expect(denied).toHaveAttribute('aria-disabled', 'true');
    } else {
      expect(denied).toBeDisabled();
    }
    await user.tab();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toHaveFocus();
    denied.click();
    expect(onClick).not.toHaveBeenCalled();

    act(() => void queryClient.setQueryData(KEY, tenant('roles:update')));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute('href'));
    await user.tab({ shift: true });
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveFocus();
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
