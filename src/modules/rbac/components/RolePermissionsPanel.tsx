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
import { PermissionMatrix } from './PermissionMatrix';
import { applyPermissionChanges, hasSamePermissions } from './permission-matrix-model';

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

  useEffect(() => {
    // El panel aparece encima de la tabla: se lleva el foco a su título.
    headingRef.current?.focus();
  }, []);

  let content;
  let editing = false;
  if (role.data && catalog.data) {
    if (catalog.data.items.length === 0) {
      content = <EmptyState title="No hay permisos en el catálogo" description="No hay permisos asignables en este ámbito." />;
    } else {
      editing = canEdit && isRoleMutable(role.data);
      content = (
        <RolePermissionsEditor
          role={role.data}
          catalog={catalog.data.items}
          editable={editing}
          actorPermissions={actorPermissions}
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
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
        {`Permisos del rol «${role.data?.name ?? roleName}»`}
      </h2>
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
  onClose: () => void;
}

function RolePermissionsEditor({ role, catalog, editable, actorPermissions, onClose }: RolePermissionsEditorProps) {
  // Solo se guardan los cambios del usuario, no una copia del conjunto: si el detalle se refresca (otro
  // administrador lo editó), se aplican sobre los permisos vigentes en lugar de sobrescribirlos.
  const [changes, setChanges] = useState<ReadonlyMap<PermissionKey, boolean>>(() => new Map());
  const [saveError, setSaveError] = useState<ApiError | null>(null);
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

  const selected = editable ? applyPermissionChanges(role.permissionKeys, changes, actorPermissions) : role.permissionKeys;
  const isDirty = !hasSamePermissions(selected, role.permissionKeys);
  const outsideCatalog = role.permissionKeys.filter((key) => !catalog.some((permission) => permission.key === key));

  const matrix = (
    <PermissionMatrix
      caption={`Permisos del rol «${role.name}» por recurso y acción`}
      catalog={catalog}
      selected={selected}
      actorPermissions={actorPermissions}
      readOnly={!editable}
      disabled={isSaving}
      onToggle={(key, granted) => setChanges((previous) => new Map(previous).set(key, granted))}
    />
  );
  const outsideCatalogNotice =
    outsideCatalog.length > 0 ? (
      <p className="text-sm text-muted-foreground">
        {`El rol tiene permisos que no están en el catálogo${editable ? ' y se conservan al guardar' : ''}: ${outsideCatalog.join(', ')}.`}
      </p>
    ) : null;

  if (!editable) {
    return (
      <>
        <p className="text-sm text-muted-foreground">
          {`Solo lectura. ${isRoleMutable(role) ? 'No tienes permiso para editar los permisos de este rol.' : SYSTEM_ROLE_IMMUTABLE_MESSAGE}`}
        </p>
        {matrix}
        {outsideCatalogNotice}
      </>
    );
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || !isDirty) {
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
        setSaveError(toApiError(raw));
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
      {outsideCatalogNotice}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
          Cancelar
        </Button>
        <Button type="submit" disabled={isSaving || !isDirty}>
          {isSaving ? 'Guardando…' : 'Guardar permisos'}
        </Button>
      </div>
    </form>
  );
}
