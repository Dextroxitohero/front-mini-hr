import { useMutation, useQuery } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ApiClient } from '@/shared/api';
import { createQueryKeys, toApiError } from '@/shared/api/query';
import { createTestApi, createTestQueryClient, renderWithQueryClient } from '@/shared/api/query/testing';
import { mockErrorResponse, mockJsonResponse, mockRawResponse } from '@/shared/api/testing';
import { ErrorState, LoadingState } from '@/shared/ui/states';

interface Item {
  id: string;
  name: string;
}

const itemKeys = createQueryKeys('test-items');

/** Componente de ejemplo SOLO de prueba: no es un endpoint de negocio. */
function ItemDetail({ api, id }: { api: ApiClient; id: string }) {
  const query = useQuery({
    queryKey: itemKeys.detail(id),
    queryFn: async ({ signal }) => (await api.get<Item>(`/test-items/${id}`, { signal })).data,
  });
  if (query.isPending) return <LoadingState label="Cargando elemento…" />;
  if (query.isError) {
    const error = toApiError(query.error);
    return <ErrorState description={error.message} requestId={error.requestId} onRetry={() => void query.refetch()} />;
  }
  return <h2>{query.data.name}</h2>;
}

describe('estados loading / error / éxito con TanStack Query', () => {
  it('loading → éxito', async () => {
    const { api } = createTestApi(mockJsonResponse({ id: '1', name: 'Elemento 1' }));
    renderWithQueryClient(<ItemDetail api={api} id="1" />);
    expect(screen.getByRole('status')).toHaveTextContent('Cargando elemento…');
    expect(await screen.findByRole('heading', { name: 'Elemento 1' })).toBeInTheDocument();
  });

  it('error con envelope: ErrorState muestra el mensaje y el folio requestId', async () => {
    const { api } = createTestApi(mockErrorResponse(404, 'NOT_FOUND', { message: 'No existe.', requestId: 'folio-404' }));
    renderWithQueryClient(<ItemDetail api={api} id="1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No existe.');
    expect(screen.getByText('folio-404')).toBeInTheDocument();
  });

  it('error no conforme (HTML): no muestra el cuerpo crudo y conserva el folio de cabecera', async () => {
    const { api } = createTestApi(mockRawResponse('<h1>nginx stack</h1>', { status: 503, headers: { 'X-Request-Id': 'folio-503' } }));
    renderWithQueryClient(<ItemDetail api={api} id="1" />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('folio-503')).toBeInTheDocument();
    expect(screen.queryByText(/nginx/)).not.toBeInTheDocument();
  });

  it('error que no es ApiError: mensaje genérico seguro', async () => {
    const { api } = createTestApi(mockJsonResponse({}));
    const broken: ApiClient = { ...api, get: () => Promise.reject(new Error('TypeError at /src/secret.ts')) };
    renderWithQueryClient(<ItemDetail api={broken} id="1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Ocurrió un error inesperado');
    expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
  });

  it('reintentar desde ErrorState vuelve a pedir y muestra el éxito', async () => {
    const { api, fetch } = createTestApi(mockErrorResponse(503, 'SERVICE_UNAVAILABLE'), mockJsonResponse({ id: '1', name: 'Recuperado' }));
    renderWithQueryClient(<ItemDetail api={api} id="1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'Recuperado' })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

function CreateItem({ api }: { api: ApiClient }) {
  const mutation = useMutation({ mutationFn: (name: string) => api.post<Item>('/test-items', { name }) });
  return (
    <button type="button" onClick={() => mutation.mutate('nuevo')} disabled={mutation.isPending}>
      {mutation.isError ? 'Falló' : 'Crear'}
    </button>
  );
}

describe('mutaciones en componentes', () => {
  it('un error de mutación se muestra una vez por toast con folio y no se reintenta', async () => {
    const notifyError = jest.fn();
    const { api, fetch } = createTestApi(mockErrorResponse(409, 'CONFLICT', { message: 'Ya existe.', requestId: 'folio-409' }));
    renderWithQueryClient(<CreateItem api={api} />, { queryClient: createTestQueryClient({ notifyError }) });
    await userEvent.click(screen.getByRole('button', { name: 'Crear' }));
    expect(await screen.findByRole('button', { name: 'Falló' })).toBeInTheDocument();
    await waitFor(() => expect(notifyError).toHaveBeenCalledWith('No se pudo completar la operación', { description: 'Ya existe.', requestId: 'folio-409' }));
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
