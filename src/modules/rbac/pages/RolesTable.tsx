import { useMemo, useRef, useState } from 'react';
import { KeyRound, Lock, Pencil, Trash2 } from 'lucide-react';
import type { ApiError } from '@/shared/api';
import { toApiError } from '@/shared/api/query';
import { Button } from '@/shared/ui/components/button';
import { ConfirmDialog } from '@/shared/ui/confirm';
import { DataTable, type DataTableColumn } from '@/shared/ui/data-table';
import { AccessDeniedState, ErrorState } from '@/shared/ui/states';
import { notify } from '@/shared/ui/toast';
import type { Role } from '../api/types';
import { ROLE_SCOPE_LABELS } from '../components/labels';
import { RoleTypeBadge } from '../components/RoleTypeBadge';
import { SYSTEM_ROLE_IMMUTABLE_MESSAGE, isRoleMutable, useDeleteRole } from '../hooks/useRoleMutations';
import { useRolesList } from '../hooks/useRolesList';

const BASE_COLUMNS: readonly DataTableColumn<Role>[] = [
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

/** `trigger` es el botón pulsado, para devolverle el foco al cerrar el panel. */
type ViewPermissionsHandler = (role: Role, trigger: HTMLButtonElement) => void;

function permissionsColumn(canEdit: boolean, onViewPermissions: ViewPermissionsHandler): DataTableColumn<Role> {
  return {
    id: 'permissions',
    header: 'Permisos',
    cell: (role) => {
      const verb = canEdit && isRoleMutable(role) ? 'Editar' : 'Ver';
      return (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`${verb} permisos del rol ${role.name}`}
          onClick={(event) => onViewPermissions(role, event.currentTarget)}
        >
          <KeyRound aria-hidden="true" />
          <span aria-hidden="true">{verb} permisos</span>
        </Button>
      );
    },
  };
}

export interface RolesTableProps {
  /**
   * El actor tiene el permiso de edición del ámbito (`roles:update` en tenant) y hay destino de edición.
   * Solo UX: el backend vuelve a autorizar.
   */
  canEdit?: boolean;
  /** El actor tiene el permiso de borrado del ámbito (`roles:delete` en tenant). */
  canDelete?: boolean;
  /** Destino de "Editar" (abre el formulario de FE-05-002). Nunca se invoca con un rol `system`. */
  onEditRole?: (role: Role) => void;
  /** Abre la matriz de permisos (FE-05-003) de cualquier rol visible; en los `system` es de solo lectura. */
  onViewPermissions?: ViewPermissionsHandler;
}

interface DeleteFailure {
  roleName: string;
  error: ApiError;
}

/**
 * Tabla de roles (requiere `roles:read`; el backend vuelve a autorizar con 403 si no). Con permisos
 * de gestión añade la columna "Acciones": los roles `custom` muestran Editar/Eliminar y los `system`
 * no tienen acciones, solo el motivo accesible (regla 4, FE-05-007).
 */
export function RolesTable({ canEdit = false, canDelete = false, onEditRole, onViewPermissions }: RolesTableProps = {}) {
  const { roles, isPending, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } =
    useRolesList();
  const deleteRole = useDeleteRole();
  const [roleToDelete, setRoleToDelete] = useState<Role | null>(null);
  const [deleteFailure, setDeleteFailure] = useState<DeleteFailure | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  /** Botón «Eliminar» que abrió el diálogo; `null` tras eliminar, porque desaparece con la fila. */
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const apiError = error ? toApiError(error) : null;

  const showEdit = canEdit && onEditRole !== undefined;
  const columns = useMemo<readonly DataTableColumn<Role>[]>(() => {
    const baseColumns = onViewPermissions ? [...BASE_COLUMNS, permissionsColumn(canEdit, onViewPermissions)] : BASE_COLUMNS;
    if (!showEdit && !canDelete) {
      return baseColumns;
    }
    const editRole = (role: Role) => {
      // Defensa en profundidad: un rol de sistema nunca llega al destino de edición.
      if (isRoleMutable(role)) {
        onEditRole?.(role);
      }
    };
    const actions: DataTableColumn<Role> = {
      id: 'actions',
      header: 'Acciones',
      className: 'text-right',
      cell: (role) =>
        isRoleMutable(role) ? (
          <div className="flex justify-end gap-1">
            {showEdit ? (
              <Button type="button" variant="ghost" size="sm" aria-label={`Editar rol ${role.name}`} onClick={() => editRole(role)}>
                <Pencil aria-hidden="true" />
                <span aria-hidden="true">Editar</span>
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                aria-label={`Eliminar rol ${role.name}`}
                onClick={(event) => {
                  deleteTrigger.current = event.currentTarget;
                  setRoleToDelete(role);
                }}
              >
                <Trash2 aria-hidden="true" />
                <span aria-hidden="true">Eliminar</span>
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" data-role-actions="none">
            <Lock aria-hidden="true" className="size-3.5" />
            <span aria-hidden="true">Protegido</span>
            <span className="sr-only">{`Sin acciones: ${SYSTEM_ROLE_IMMUTABLE_MESSAGE}`}</span>
          </span>
        ),
    };
    return [...baseColumns, actions];
  }, [showEdit, canEdit, canDelete, onEditRole, onViewPermissions]);

  const confirmDelete = async () => {
    const role = roleToDelete;
    if (!role) {
      return;
    }
    setDeleteFailure(null);
    try {
      await deleteRole.mutateAsync(role);
      deleteTrigger.current = null;
      notify.success('Rol eliminado', `«${role.name}» se eliminó.`);
    } catch (raw) {
      // Sin cambios locales: la fila permanece y la lista no se invalida. El toast lo emite el
      // QueryClient (meta.errorToast); aquí queda el error persistente con su folio.
      setDeleteFailure({ roleName: role.name, error: toApiError(raw) });
    }
  };

  if (apiError?.code === 'FORBIDDEN' && roles.length === 0) {
    return <AccessDeniedState description="No tienes permiso para ver los roles." />;
  }

  return (
    // Destino estable del foco al eliminar: existe aunque la tabla quede vacía, y no depende de la página.
    <div ref={containerRef} role="group" aria-label="Lista de roles" tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {deleteFailure ? (
        <ErrorState
          title={`No se pudo eliminar «${deleteFailure.roleName}»`}
          description={deleteFailure.error.message}
          requestId={deleteFailure.error.requestId}
        />
      ) : null}
      <DataTable
        caption="Roles de sistema y personalizados"
        captionHidden
        columns={columns}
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
      <ConfirmDialog
        open={roleToDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRoleToDelete(null);
          }
        }}
        title={roleToDelete ? `¿Eliminar el rol «${roleToDelete.name}»?` : 'Eliminar rol'}
        description="Esta acción no se puede deshacer. Un rol con asignaciones activas no se puede eliminar."
        confirmLabel="Eliminar"
        destructive
        onConfirm={confirmDelete}
        returnFocus={() => (deleteTrigger.current?.isConnected ? deleteTrigger.current : containerRef.current)}
      />
    </div>
  );
}
