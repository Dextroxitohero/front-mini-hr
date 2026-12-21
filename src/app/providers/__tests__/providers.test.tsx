import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { AppProviders, QueryProvider } from '@/app/providers';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';
import { createTestQueryClient } from '@/shared/api/query/testing';

function ClientProbe({ onClient }: { onClient: (client: QueryClient) => void }) {
  onClient(useQueryClient());
  return null;
}

describe('QueryProvider', () => {
  it('usa el cliente recibido', () => {
    const client = createTestQueryClient();
    let seen: QueryClient | undefined;
    render(
      <QueryProvider client={client}>
        <ClientProbe onClient={(c) => (seen = c)} />
      </QueryProvider>,
    );
    expect(seen).toBe(client);
  });

  it('sin cliente crea uno propio y estable entre renders', () => {
    const seen: QueryClient[] = [];
    const ui = () => (
      <QueryProvider>
        <ClientProbe onClient={(c) => seen.push(c)} />
      </QueryProvider>
    );
    const { rerender } = render(ui());
    rerender(ui());
    expect(seen[0]).toBeInstanceOf(QueryClient);
    expect(seen[1]).toBe(seen[0]);
    expect(seen[0]!.getDefaultOptions().mutations?.retry).toBe(false);
  });
});

describe('AppProviders + SessionQueryCacheGuard', () => {
  const sessions = Object.values(MOCK_SESSIONS) as Session[];

  function Harness({ expose }: { expose: (api: { client: QueryClient; session: ReturnType<typeof useSession> }) => void }) {
    expose({ client: useQueryClient(), session: useSession() });
    return <p>contenido</p>;
  }

  it('monta sesión + query y vacía el caché al cambiar de identidad o cerrar sesión', () => {
    let api!: { client: QueryClient; session: ReturnType<typeof useSession> };
    render(
      <AppProviders>
        <Harness expose={(value) => (api = value)} />
      </AppProviders>,
    );
    expect(screen.getByText('contenido')).toBeInTheDocument();

    act(() => api.session.signIn(sessions[0]!));
    api.client.setQueryData(['users', 'detail', 'u-1'], { id: 'u-1' });
    // Mismo usuario re-autenticado: el caché se conserva.
    act(() => api.session.signIn({ ...sessions[0]! }));
    expect(api.client.getQueryData(['users', 'detail', 'u-1'])).toEqual({ id: 'u-1' });

    act(() => api.session.signIn(sessions[1]!));
    expect(api.client.getQueryData(['users', 'detail', 'u-1'])).toBeUndefined();

    api.client.setQueryData(['users', 'detail', 'u-2'], { id: 'u-2' });
    act(() => api.session.signOut());
    expect(api.client.getQueryData(['users', 'detail', 'u-2'])).toBeUndefined();
  });
});
