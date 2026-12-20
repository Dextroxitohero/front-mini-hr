import { render, screen } from '@testing-library/react';
import { createApiClient, isApiError } from '@/shared/api';
import { createFetchMock, mockErrorResponse, mockRawResponse } from '@/shared/api/testing';
import { DataTable } from '@/shared/ui/data-table';
import { ErrorState } from '@/shared/ui/states';

async function failWith(...responses: Parameters<typeof createFetchMock>) {
  const { fetch } = createFetchMock(...responses);
  const client = createApiClient({ baseUrl: 'https://gw.test', fetch });
  try {
    await client.get('/users');
  } catch (error) {
    if (isApiError(error)) return error;
  }
  throw new Error('se esperaba un ApiError');
}

describe('ApiError con los estados de UI (FE-01-008/013)', () => {
  it('ErrorState muestra el mensaje seguro y el folio requestId del envelope', async () => {
    const error = await failWith(mockErrorResponse(403, 'FORBIDDEN', { message: 'Sin permiso.', requestId: 'folio-403' }));
    render(<ErrorState description={error.message} requestId={error.requestId} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Sin permiso.');
    expect(screen.getByText('folio-403')).toBeInTheDocument();
  });

  it('DataTable acepta el ApiError directamente y no muestra el cuerpo HTML crudo', async () => {
    const error = await failWith(
      mockRawResponse('<h1>Bad Gateway nginx</h1>', { status: 502, headers: { 'X-Request-Id': 'folio-502' } }),
    );
    render(<DataTable caption="Usuarios" columns={[]} rows={[]} getRowId={() => ''} error={error} />);
    expect(screen.getByText('folio-502')).toBeInTheDocument();
    expect(screen.queryByText(/nginx/)).not.toBeInTheDocument();
  });
});
