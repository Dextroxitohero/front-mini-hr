import { useState } from 'react';
import { toApiError } from '@/shared/api/query';
import { AccessDeniedState, ErrorState, LoadingState } from '@/shared/ui/states';
import { rolesDeletePermission, rolesReadPermission, rolesUpdatePermission, type PermissionKey, type Role } from '../api/types';
import { RoleEditPlaceholder } from '../components/RoleEditPlaceholder';
import { useEffectivePermissions } from '../hooks/useEffectivePermissions';
import { RolesTable } from './RolesTable';

/**
 * Página de roles de sistema y personalizados (FE-05-001, acciones FE-05-007). Muestra la tabla solo
 * si el contexto efectivo incluye el permiso de lectura de roles de su ámbito (`roles:read` en tenant,
 * `platform-roles:read` en plataforma, §11.2). Editar/Eliminar dependen de `roles:update`/`roles:delete`;
 * §11 no define claves de plataforma para ellos, así que en plataforma la tabla es de solo lectura.
 * Todo es control de UX: el backend autoriza cada petición.
 */
export function RolesPage() {
  const effective = useEffectivePermissions();
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const has = (permission: PermissionKey | null) => permission !== null && effective.can(permission);

  let content;
  if (effective.isPending) {
    content = <LoadingState label="Cargando permisos…" />;
  } else if (effective.isError) {
    const error = toApiError(effective.error);
    content = (
      <ErrorState
        title="No pudimos verificar tus permisos"
        description={error.message}
        requestId={error.requestId}
        onRetry={() => void effective.refetch()}
      />
    );
  } else if (!effective.can(rolesReadPermission(effective.data.scope))) {
    content = <AccessDeniedState description="No tienes permiso para ver los roles." />;
  } else {
    const canEdit = has(rolesUpdatePermission(effective.data.scope));
    content = (
      <>
        {canEdit && editingRole ? <RoleEditPlaceholder role={editingRole} onClose={() => setEditingRole(null)} /> : null}
        <RolesTable
          canEdit={canEdit}
          canDelete={has(rolesDeletePermission(effective.data.scope))}
          onEditRole={setEditingRole}
        />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Roles</h1>
        <p className="text-sm text-muted-foreground">
          Roles de sistema (protegidos) y roles personalizados de tu ámbito.
        </p>
      </header>
      {content}
    </div>
  );
}
