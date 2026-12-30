import { useId, useMemo } from 'react';
import { Lock } from 'lucide-react';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/components/table';
import type { Permission, PermissionKey } from '../api/types';
import { actionLabel } from './labels';
import { buildPermissionMatrix } from './permission-matrix-model';

export interface PermissionMatrixProps {
  /** Descripción accesible de la tabla. */
  caption: string;
  catalog: readonly Permission[];
  selected: readonly PermissionKey[];
  /** Permisos efectivos del actor: los que no posee no se pueden otorgar ni quitar (regla 6, solo UX). */
  actorPermissions: readonly PermissionKey[];
  readOnly?: boolean;
  /** Deshabilita temporalmente la edición (p. ej. mientras se guarda). */
  disabled?: boolean;
  onToggle?: (key: PermissionKey, granted: boolean) => void;
}

/** Matriz recurso × acción (FE-05-003): recursos como filas, acciones como columnas, una casilla por permiso. */
export function PermissionMatrix({
  caption,
  catalog,
  selected,
  actorPermissions,
  readOnly = false,
  disabled = false,
  onToggle,
}: PermissionMatrixProps) {
  const notHeldId = useId();
  const { actions, rows } = useMemo(() => buildPermissionMatrix(catalog), [catalog]);
  const isLocked = (permission: Permission) => !readOnly && !actorPermissions.includes(permission.key);

  const renderPermission = (permission: Permission) => {
    const locked = isLocked(permission);
    return (
      <label className="inline-flex items-center gap-1 p-1" title={permission.description}>
        <input
          type="checkbox"
          className="size-4 accent-primary disabled:cursor-not-allowed disabled:opacity-60"
          checked={selected.includes(permission.key)}
          disabled={readOnly || disabled || locked}
          aria-describedby={locked ? notHeldId : undefined}
          onChange={(event) => onToggle?.(permission.key, event.target.checked)}
        />
        {locked ? <Lock aria-hidden="true" className="size-3.5 text-muted-foreground" /> : null}
        <span className="sr-only">{`${permission.description} (${permission.key})`}</span>
      </label>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-md border">
        <Table>
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Recurso</TableHead>
              {actions.map((action) => (
                <TableHead key={action} scope="col" className="text-center">
                  {actionLabel(action)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.resource}>
                <TableHead scope="row" className="font-mono text-xs">
                  {row.resource}
                </TableHead>
                {actions.map((action) => {
                  const permission = row.permissions.get(action);
                  return (
                    <TableCell key={action} className="text-center">
                      {permission ? (
                        renderPermission(permission)
                      ) : (
                        <span className="text-muted-foreground">
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">No aplica</span>
                        </span>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {catalog.some(isLocked) ? (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Lock aria-hidden="true" className="size-3.5 shrink-0" />
          <span id={notHeldId}>No posees este permiso: no puedes otorgarlo ni quitarlo.</span>
        </p>
      ) : null}
    </div>
  );
}
