import { screen, within } from '@testing-library/react';
import { DataTable, type DataTableColumn } from '@/shared/ui/data-table';
import { renderWithUser } from '@/test/render';

interface Employee {
  id: string;
  name: string;
  position: string;
}

const columns: DataTableColumn<Employee>[] = [
  { id: 'name', header: 'Nombre', cell: (row) => row.name },
  { id: 'position', header: 'Puesto', cell: (row) => row.position },
];

const rows: Employee[] = [
  { id: 'e1', name: 'Ana López', position: 'Analista' },
  { id: 'e2', name: 'Luis Pérez', position: 'Supervisor' },
];

describe('DataTable', () => {
  it('renderiza encabezados con scope=col, caption accesible y filas', () => {
    renderWithUser(<DataTable columns={columns} rows={rows} getRowId={(r) => r.id} caption="Empleados" captionHidden />);

    const table = screen.getByRole('table', { name: 'Empleados' });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual(['Nombre', 'Puesto']);
    headers.forEach((h) => expect(h).toHaveAttribute('scope', 'col'));

    const bodyRows = within(table).getAllByRole('row').slice(1);
    expect(bodyRows).toHaveLength(2);
    expect(within(bodyRows[0]!).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Ana López', 'Analista']);
  });

  it('muestra estado de carga en lugar de la tabla', () => {
    renderWithUser(<DataTable columns={columns} rows={[]} getRowId={(r) => r.id} caption="Empleados" isLoading />);

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando empleados…');
  });

  it('muestra el error con folio y permite reintentar', async () => {
    const onRetry = jest.fn();
    const { user } = renderWithUser(
      <DataTable
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        caption="Empleados"
        error={{ message: 'No se pudo cargar.', requestId: 'req-123' }}
        onRetry={onRetry}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('No se pudo cargar.');
    expect(alert).toHaveTextContent('Folio de soporte: req-123');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('muestra el estado vacío cuando no hay filas', () => {
    renderWithUser(
      <DataTable columns={columns} rows={[]} getRowId={(r) => r.id} caption="Empleados" emptyTitle="Sin empleados" />,
    );

    expect(screen.getByRole('heading', { name: 'Sin empleados' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
