import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { ApiError } from '@/shared/api';
import { toApiError } from '@/shared/api/query';
import { Button } from '@/shared/ui/components/button';
import { AccessDeniedState, EmptyState, ErrorState, LoadingState } from '@/shared/ui/states';
import { notify } from '@/shared/ui/toast';
import type { Permission, PermissionKey } from '../api/types';
import { usePermissionCatalog } from '../hooks/usePermissionCatalog';
import { SYSTEM_ROLE_IMMUTABLE_MESSAGE, isRoleMutable, useSetRolePermissions } from '../hooks/useRoleMutations';
import { useRolePermissions, type RoleWithPermissions } from '../hooks/useRolePermissions';
import { OutsideCatalogPermissions } from './OutsideCatalogPermissions';
import { PermissionMatrix } from './PermissionMatrix';
import { RoleHistoryLink } from './RoleHistoryLink';
import { applyPermissionChanges, findRejectedKeys, hasSamePermissions } from './permission-matrix-model';

export interface RolePermissionsPanelProps {
  roleId: string;
  /** Nombre mostrado mientras carga el detalle. */
  roleName: string;
  /** El actor tiene el permiso de edición del ámbito (`roles:update` en tenant; nunca en plataforma). */
  canEdit: boolean;
  /** Permisos efectivos del actor (`GET /permissions/effective`). */
  actorPermissions: readonly PermissionKey[];
  onClose: () => void;
}

const EMPTY_CATALOG = (
  <EmptyState title="No hay permisos en el catálogo" description="No hay permisos asignables en este ámbito." />
);

/**
 * Permisos de un rol (FE-05-003): lee el catálogo y el detalle del rol y muestra la matriz recurso × acción.
 * Solo se edita un rol `custom` con `canEdit`; el resto es de solo lectura. Es solo UX: el backend vuelve a
 * autorizar y a impedir el escalamiento (`RBAC_PRIVILEGE_ESCALATION`).
 */
export function RolePermissionsPanel({ roleId, roleName, canEdit, actorPermissions, onClose }: RolePermissionsPanelProps) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const role = useRolePermissions(roleId);
  const catalog = usePermissionCatalog();
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  useEffect(() => {
    // El panel aparece encima de la tabla: se lleva el foco a su título.
    headingRef.current?.focus();
  }, []);

  let content;
  let editing = false;
  if (role.data && catalog.data) {
    if (catalog.data.items.length === 0 && role.data.permissionKeys.length === 0) {
      content = EMPTY_CATALOG;
    } else {
      editing = canEdit && isRoleMutable(role.data);
      content = (
        <RolePermissionsEditor
          role={role.data}
          catalog={catalog.data.items}
          editable={editing}
          actorPermissions={actorPermissions}
          onDirtyChange={setHasUnsavedChanges}
          onClose={onClose}
        />
      );
    }
  } else if (role.isError || catalog.isError) {
    const error = toApiError(role.error ?? catalog.error);
    content =
      error.code === 'FORBIDDEN' ? (
        <AccessDeniedState description="No tienes permiso para ver los permisos de este rol." />
      ) : (
        <ErrorState
          title="No pudimos cargar los permisos del rol"
          description={error.message}
          requestId={error.requestId}
          onRetry={() => {
            if (role.isError) {
              void role.refetch();
            }
            if (catalog.isError) {
              void catalog.refetch();
            }
          }}
        />
      );
  } else {
    content = <LoadingState label="Cargando permisos del rol…" />;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
          {`Permisos del rol «${role.data?.name ?? roleName}»`}
        </h2>
        {/* Salir de la página descartaría sin aviso los cambios sin guardar. */}
        {hasUnsavedChanges ? null : <RoleHistoryLink roleId={roleId}>Historial</RoleHistoryLink>}
      </div>
      {content}
      {editing ? null : (
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      )}
    </section>
  );
}

interface RolePermissionsEditorProps {
  role: RoleWithPermissions;
  catalog: readonly Permission[];
  editable: boolean;
  actorPermissions: readonly PermissionKey[];
  /** Indica si hay cambios sin guardar. Debe ser estable. */
  onDirtyChange: (isDirty: boolean) => void;
  onClose: () => void;
}

function RolePermissionsEditor({ role, catalog, editable, actorPermissions, onDirtyChange, onClose }: RolePermissionsEditorProps) {
  // Solo se guardan los cambios del usuario, no una copia del conjunto: si el detalle se refresca (otro
  // administrador lo editó), se aplican sobre los permisos vigentes en lugar de sobrescribirlos.
  const [changes, setChanges] = useState<ReadonlyMap<PermissionKey, boolean>>(() => new Map());
  const [saveError, setSaveError] = useState<ApiError | null>(null);
  // Claves que el servidor rechazó por desconocidas: cuentan como fuera del catálogo aunque el nuestro las tenga.
  const [rejectedKeys, setRejectedKeys] = useState<ReadonlySet<PermissionKey>>(() => new Set());
  const blockedReasonId = useId();
  const setRolePermissions = useSetRolePermissions();
  const submitting = useRef(false);
  const mounted = useRef(true);
  const isSaving = setRolePermissions.isPending;

  useEffect(() => {
    mounted.current = true;
    return () => {
      // Si la sesión cambia o se cierra el panel con la petición en vuelo, su resultado se ignora.
      mounted.current = false;
    };
  }, []);

  const unknownKeys = [...new Set([...role.permissionKeys, ...changes.keys()])].filter(
    (key) => rejectedKeys.has(key) || !catalog.some((permission) => permission.key === key),
  );
  const selected = editable
    ? applyPermissionChanges(role.permissionKeys, changes, actorPermissions, unknownKeys)
    : role.permissionKeys;
  const isDirty = !hasSamePermissions(selected, role.permissionKeys);
  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);
  const outsideCatalog = unknownKeys.filter((key) => selected.includes(key));
  const removedKeys = unknownKeys.filter((key) => changes.get(key) === false && !selected.includes(key));
  // §11.4: el servidor valida el conjunto completo; con una clave desconocida el `PUT` siempre fallaría.
  const isBlocked = outsideCatalog.length > 0;
  const toggle = (key: PermissionKey, granted: boolean) => setChanges((previous) => new Map(previous).set(key, granted));

  const matrix = catalog.length === 0 ? EMPTY_CATALOG : (
    <PermissionMatrix
      caption={`Permisos del rol «${role.name}» por recurso y acción`}
      catalog={catalog}
      selected={selected}
      actorPermissions={actorPermissions}
      readOnly={!editable}
      disabled={isSaving}
      onToggle={toggle}
    />
  );

  if (!editable) {
    return (
      <>
        <p className="text-sm text-muted-foreground">
          {`Solo lectura. ${isRoleMutable(role) ? 'No tienes permiso para editar los permisos de este rol.' : SYSTEM_ROLE_IMMUTABLE_MESSAGE}`}
        </p>
        {matrix}
        <OutsideCatalogPermissions keys={outsideCatalog} />
      </>
    );
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || !isDirty || isBlocked) {
      return;
    }
    submitting.current = true;
    setSaveError(null);
    try {
      await setRolePermissions.mutateAsync({ role, permissionKeys: selected });
      if (mounted.current) {
        notify.success('Permisos actualizados', `Los permisos de «${role.name}» se guardaron.`);
        onClose();
      }
    } catch (raw) {
      if (mounted.current) {
        const error = toApiError(raw);
        setSaveError(error);
        if (error.code === 'RBAC_UNKNOWN_PERMISSION') {
          const rejected = findRejectedKeys(error.details, selected);
          setRejectedKeys((previous) => new Set([...previous, ...rejected]));
        }
      }
    } finally {
      submitting.current = false;
    }
  };

  return (
    <form
      aria-label={`Editar permisos del rol «${role.name}»`}
      aria-busy={isSaving || undefined}
      className="flex flex-col gap-4"
      onSubmit={(event) => void submit(event)}
    >
      {saveError ? (
        <ErrorState title="No se pudieron guardar los permisos" description={saveError.message} requestId={saveError.requestId} />
      ) : null}
      {matrix}
      <OutsideCatalogPermissions
        keys={outsideCatalog}
        removedKeys={removedKeys}
        rejectedKeys={rejectedKeys}
        disabled={isSaving}
        onRemove={(key) => toggle(key, false)}
      />
      {isBlocked ? (
        <p id={blockedReasonId} className="text-sm text-muted-foreground">
          Para guardar, quita antes los permisos fuera del catálogo.
        </p>
      ) : null}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
          Cancelar
        </Button>
        <Button
          type="submit"
          disabled={isSaving || !isDirty || isBlocked}
          aria-describedby={isBlocked ? blockedReasonId : undefined}
        >
          {isSaving ? 'Guardando…' : 'Guardar permisos'}
        </Button>
      </div>
    </form>
  );
}
