import { toApiError } from '@/shared/api/query';
import { Button } from '@/shared/ui/components/button';
import { DataTable, type DataTableColumn } from '@/shared/ui/data-table';
import { AccessDeniedState, ErrorState } from '@/shared/ui/states';
import type { Role } from '../api/types';
import { ROLE_SCOPE_LABELS } from '../components/labels';
import { RoleTypeBadge } from '../components/RoleTypeBadge';
import { useRolesList } from '../hooks/useRolesList';

const COLUMNS: readonly DataTableColumn<Role>[] = [
  { id: 'name', header: 'Nombre', cell: (role) => <span className="font-medium">{role.name}</span> },
  {
    id: 'description',
    header: 'Descripción',
    cell: (role) =>
      role.description ? (
        role.description
      ) : (
        <span className="text-muted-foreground">
          <span aria-hidden="true">—</span>
          <span className="sr-only">Sin descripción</span>
        </span>
      ),
  },
  { id: 'type', header: 'Tipo', cell: (role) => <RoleTypeBadge type={role.type} /> },
  { id: 'scope', header: 'Ámbito', cell: (role) => ROLE_SCOPE_LABELS[role.scope] },
  {
    id: 'permissionCount',
    header: 'Nº de permisos',
    className: 'text-right tabular-nums',
    cell: (role) => role.permissionCount,
  },
];

/** Tabla de roles (requiere `roles:read`; el backend vuelve a autorizar con 403 si no). */
export function RolesTable() {
  const { roles, isPending, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } =
    useRolesList();
  const apiError = error ? toApiError(error) : null;

  if (apiError?.code === 'FORBIDDEN' && roles.length === 0) {
    return <AccessDeniedState description="No tienes permiso para ver los roles." />;
  }

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        caption="Roles de sistema y personalizados"
        captionHidden
        columns={COLUMNS}
        rows={roles}
        getRowId={(role) => role.id}
        isLoading={isPending}
        error={roles.length === 0 && apiError ? { message: apiError.message, requestId: apiError.requestId } : null}
        onRetry={() => void refetch()}
        emptyTitle="No hay roles para mostrar"
        emptyDescription="Cuando se definan roles en este ámbito aparecerán aquí."
      />
      {isFetchNextPageError && apiError ? (
        <ErrorState
          title="No pudimos cargar más roles"
          description={apiError.message}
          requestId={apiError.requestId}
          onRetry={() => void fetchNextPage()}
        />
      ) : null}
      {hasNextPage && !isFetchNextPageError ? (
        <div className="flex justify-center">
          <Button type="button" variant="outline" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>
            {isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
