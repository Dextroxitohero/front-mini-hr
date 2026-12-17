import type { ReactNode } from 'react';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/components/table';
import { cn } from '@/shared/ui/lib/utils';
import { EmptyState, ErrorState, LoadingState } from '@/shared/ui/states';

export interface DataTableColumn<Row> {
  id: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  /** Clases para <th> y <td> (alineación, ancho, ocultar en móvil, ...). */
  className?: string;
}

export interface DataTableProps<Row> {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  getRowId: (row: Row) => string;
  /** Descripción accesible de la tabla (obligatoria). Visible solo para lectores si captionHidden. */
  caption: string;
  captionHidden?: boolean;
  isLoading?: boolean;
  /** Error a mostrar en lugar de las filas (mensaje seguro + requestId del envelope). */
  error?: { message?: string; requestId?: string } | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: ReactNode;
  emptyAction?: ReactNode;
  className?: string;
}

/**
 * Tabla base con estados de carga, error y vacío. No pagina ni ordena por sí misma:
 * la paginación por cursor del contrato la controla quien la usa (botón "Cargar más", etc.).
 */
export function DataTable<Row>({
  columns,
  rows,
  getRowId,
  caption,
  captionHidden = false,
  isLoading = false,
  error,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  className,
}: DataTableProps<Row>) {
  if (isLoading) {
    return <LoadingState label={`Cargando ${caption.toLowerCase()}…`} className={className} />;
  }
  if (error) {
    return (
      <ErrorState description={error.message} requestId={error.requestId} onRetry={onRetry} className={className} />
    );
  }
  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} className={className} />;
  }

  return (
    <div className={cn('rounded-md border', className)}>
      <Table>
        <TableCaption className={cn('mb-2', captionHidden && 'sr-only')}>{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column.id} scope="col" className={column.className}>
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={getRowId(row)}>
              {columns.map((column) => (
                <TableCell key={column.id} className={column.className}>
                  {column.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
