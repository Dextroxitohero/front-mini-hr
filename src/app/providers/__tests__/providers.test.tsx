import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { memo, StrictMode, type ReactNode } from 'react';
import { AppProviders, QueryProvider, sessionIdentityKey } from '@/app/providers';
import { ApiError } from '@/shared/api';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';

const SUPERADMIN: Session = MOCK_SESSIONS.superadmin;
const TENANT_ADMIN: Session = MOCK_SESSIONS.tenantAdmin;
const EMPLOYEE: Session = MOCK_SESSIONS.employee;

function ClientProbe({ onClient }: { onClient: (client: QueryClient) => void }) {
  onClient(useQueryClient());
  return null;
}

describe('sessionIdentityKey', () => {
  it('distingue usuario, tenant y ámbito; sin sesión es anonymous', () => {
    expect(sessionIdentityKey(null)).toBe('anonymous');
    expect(sessionIdentityKey(SUPERADMIN)).not.toBe(sessionIdentityKey({ ...SUPERADMIN, tenantId: 't-2' }));
    expect(sessionIdentityKey(SUPERADMIN)).not.toBe(sessionIdentityKey({ ...SUPERADMIN, scope: 'self' }));
    expect(sessionIdentityKey(SUPERADMIN)).toBe(sessionIdentityKey({ ...SUPERADMIN, displayName: 'otro nombre' }));
  });
});

describe('QueryProvider', () => {
  it('usa el cliente recibido y no lo limpia al desmontar', async () => {
    const client = new QueryClient();
    client.setQueryData(['k'], 1);
    let seen: QueryClient | undefined;
    const { unmount } = render(
      <QueryProvider client={client}>
        <ClientProbe onClient={(c) => (seen = c)} />
      </QueryProvider>,
    );
    expect(seen).toBe(client);
    unmount();
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    expect(client.getQueryData(['k'])).toBe(1);
  });

  it('sin cliente crea uno propio, estable entre renders, y lo vacía al desmontar', async () => {
    const seen: QueryClient[] = [];
    const ui = () => (
      <QueryProvider>
        <ClientProbe onClient={(c) => seen.push(c)} />
      </QueryProvider>
    );
    const { rerender, unmount } = render(ui());
    rerender(ui());
    expect(seen[0]).toBeInstanceOf(QueryClient);
    expect(seen[1]).toBe(seen[0]);
    expect(seen[0]!.getDefaultOptions().mutations?.retry).toBe(false);

    seen[0]!.setQueryData(['k'], 1);
    unmount();
    await waitFor(() => expect(seen[0]!.getQueryCache().getAll()).toHaveLength(0));
  });

  it('onUnauthenticated se lee vía ref: cambiar la prop surte efecto sin recrear el cliente', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const seen: QueryClient[] = [];
    const ui = (handler: jest.Mock) => (
      <QueryProvider onUnauthenticated={handler}>
        <ClientProbe onClient={(c) => seen.push(c)} />
      </QueryProvider>
    );
    const { rerender } = render(ui(first));
    rerender(ui(second));
    const client = seen.at(-1)!;
    expect(client).toBe(seen[0]);
    const unauthenticated = new ApiError({
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'x',
      requestId: 'f',
      requestIdSource: 'body',
      clientRequestId: 'f',
    });
    await client
      .fetchQuery({ queryKey: ['me'], queryFn: () => Promise.reject(unauthenticated), retry: false })
      .catch(() => undefined);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(unauthenticated, { type: 'query', queryKey: ['me'] });
  });
});

describe('AppProviders — aislamiento del caché por identidad con useQuery montado', () => {
  interface Controls {
    signIn: (session: Session) => void;
    signOut: () => void;
  }

  function SessionControls({ expose }: { expose: (controls: Controls) => void }) {
    const { signIn, signOut } = useSession();
    expose({ signIn, signOut });
    return null;
  }

  /** queryFn que devuelve T1, T2, … en cada llamada (o la respuesta que se le indique). */
  function createUsersQueryFn(responses?: Array<(signal: AbortSignal) => Promise<string>>) {
    let calls = 0;
    const fn = jest.fn(({ signal }: { signal: AbortSignal }) => {
      calls += 1;
      const custom = responses?.[calls - 1];
      return custom ? custom(signal) : Promise.resolve(`T${calls}`);
    });
    return fn;
  }

  type UsersQueryFn = ReturnType<typeof createUsersQueryFn>;

  /** No consume la sesión y está memoizado: solo re-renderiza por su propio useQuery. */
  const UnawareUsers = memo(function UnawareUsers({ queryFn }: { queryFn: UsersQueryFn }) {
    const query = useQuery({ queryKey: ['users', 'list', {}], queryFn });
    return <p data-testid="unaware">{query.isPending ? 'cargando' : String(query.data)}</p>;
  });

  /** Consume la sesión y registra cada render (identidad + dato visible). */
  function AwareUsers({ queryFn, log }: { queryFn: UsersQueryFn; log: string[] }) {
    const { session } = useSession();
    const query = useQuery({ queryKey: ['users', 'list', {}], queryFn });
    log.push(`${session?.userId ?? 'anon'}:${query.data ?? '-'}`);
    return null;
  }

  function setup(children: (queryFn: UsersQueryFn) => ReactNode, queryFn = createUsersQueryFn(), wrap = (n: ReactNode) => n) {
    let controls!: Controls;
    render(
      wrap(
        <AppProviders>
          <SessionControls expose={(c) => (controls = c)} />
          {children(queryFn)}
        </AppProviders>,
      ),
    );
    return { controls: () => controls, queryFn };
  }

  it('(a) un componente que no consume la sesión no conserva el dato anterior y vuelve a pedir', async () => {
    const { controls, queryFn } = setup((fn) => <UnawareUsers queryFn={fn} />);
    act(() => controls().signIn(SUPERADMIN));
    await waitFor(() => expect(screen.getByTestId('unaware')).toHaveTextContent('T2'));

    act(() => controls().signIn(TENANT_ADMIN));
    expect(screen.getByTestId('unaware')).not.toHaveTextContent('T2');
    await waitFor(() => expect(screen.getByTestId('unaware')).toHaveTextContent('T3'));
    expect(queryFn).toHaveBeenCalledTimes(3);
  });

  it('(a) cerrar sesión también descarta los datos de la identidad anterior', async () => {
    const { controls } = setup((fn) => <UnawareUsers queryFn={fn} />);
    act(() => controls().signIn(EMPLOYEE));
    await waitFor(() => expect(screen.getByTestId('unaware')).toHaveTextContent('T2'));
    act(() => controls().signOut());
    expect(screen.getByTestId('unaware')).not.toHaveTextContent('T2');
    await waitFor(() => expect(screen.getByTestId('unaware')).toHaveTextContent('T3'));
  });

  it('(b) ningún render muestra la nueva identidad con el dato de la anterior', async () => {
    const log: string[] = [];
    const { controls } = setup((fn) => <AwareUsers queryFn={fn} log={log} />);
    act(() => controls().signIn(SUPERADMIN));
    await waitFor(() => expect(log.at(-1)).toBe(`${SUPERADMIN.userId}:T2`));

    act(() => controls().signIn(TENANT_ADMIN));
    await waitFor(() => expect(log.at(-1)).toBe(`${TENANT_ADMIN.userId}:T3`));

    const leaked = log.filter((entry) => entry.startsWith(`${TENANT_ADMIN.userId}:`) && !entry.endsWith(':T3') && !entry.endsWith(':-'));
    expect(leaked).toEqual([]);
    expect(log).toContain(`${TENANT_ADMIN.userId}:-`);
  });

  it('(c) una query en vuelo durante el cambio se cancela y el componente se resuelve con el cliente nuevo', async () => {
    let firstSignal: AbortSignal | undefined;
    const queryFn = createUsersQueryFn([
      (signal) => Promise.resolve(`T1-${signal.aborted}`),
      (signal) => {
        firstSignal = signal;
        return new Promise<string>(() => undefined); // nunca responde
      },
    ]);
    const { controls } = setup((fn) => <UnawareUsers queryFn={fn} />, queryFn);
    await waitFor(() => expect(screen.getByTestId('unaware')).toHaveTextContent('T1-false'));

    act(() => controls().signIn(SUPERADMIN));
    await waitFor(() => expect(firstSignal).toBeDefined());
    expect(screen.getByTestId('unaware')).toHaveTextContent('cargando');

    act(() => controls().signIn(TENANT_ADMIN));
    await waitFor(() => expect(screen.getByTestId('unaware')).toHaveTextContent('T3'));
    await waitFor(() => expect(firstSignal!.aborted).toBe(true));
  });

  it('funciona bajo StrictMode (doble montaje de efectos en desarrollo)', async () => {
    const clients: QueryClient[] = [];
    const { controls } = setup(
      (fn) => (
        <>
          <ClientProbe onClient={(c) => clients.push(c)} />
          <UnawareUsers queryFn={fn} />
        </>
      ),
      createUsersQueryFn(),
      (node) => <StrictMode>{node}</StrictMode>,
    );
    await waitFor(() => expect(screen.getByTestId('unaware')).toHaveTextContent(/^T\d$/));
    // El desmontaje simulado de StrictMode no debe vaciar el cliente vivo (limpieza diferida).
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    const live = clients.at(-1)!;
    const shown = screen.getByTestId('unaware').textContent;
    expect(live.getQueryData(['users', 'list', {}])).toBe(shown);
    await act(() => live.invalidateQueries({ queryKey: ['users'] }));
    await waitFor(() => expect(screen.getByTestId('unaware').textContent).not.toBe(shown));

    const beforeSwitch = screen.getByTestId('unaware').textContent;
    act(() => controls().signIn(TENANT_ADMIN));
    expect(screen.getByTestId('unaware')).toHaveTextContent('cargando');
    await waitFor(() => expect(screen.getByTestId('unaware')).toHaveTextContent(/^T\d$/));
    expect(screen.getByTestId('unaware').textContent).not.toBe(beforeSwitch);
  });

  it('el cliente de la identidad anterior se vacía tras el cambio', async () => {
    const clients: QueryClient[] = [];
    const { controls } = setup((fn) => (
      <>
        <ClientProbe onClient={(c) => clients.push(c)} />
        <UnawareUsers queryFn={fn} />
      </>
    ));
    act(() => controls().signIn(SUPERADMIN));
    await waitFor(() => expect(screen.getByTestId('unaware')).toHaveTextContent('T2'));
    const previous = clients.at(-1)!;
    expect(previous.getQueryData(['users', 'list', {}])).toBe('T2');

    act(() => controls().signIn(TENANT_ADMIN));
    expect(clients.at(-1)).not.toBe(previous);
    await waitFor(() => expect(previous.getQueryCache().getAll()).toHaveLength(0));
  });
});
