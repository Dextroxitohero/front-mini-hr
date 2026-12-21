import { useState } from 'react';
import { Plus } from 'lucide-react';
import { toApiError } from '@/shared/api/query';
import { useSession, type Session } from '@/shared/auth';
import { Button } from '@/shared/ui/components/button';
import { AccessDeniedState, ErrorState, LoadingState } from '@/shared/ui/states';
import {
  rolesCreatePermission,
  rolesDeletePermission,
  rolesReadPermission,
  rolesUpdatePermission,
  type PermissionKey,
  type Role,
} from '../api/types';
import { RoleForm } from '../components/RoleForm';
import { useEffectivePermissions } from '../hooks/useEffectivePermissions';
import { isRoleMutable } from '../hooks/useRoleMutations';
import { RolesTable } from './RolesTable';

/** Formulario abierto: crear, o editar un rol concreto. */
type FormTarget = { mode: 'create' } | { mode: 'edit'; role: Role };

/** Identidad de sesión (usuario + ámbito + tenant): un formulario abierto nunca sobrevive a su cambio. */
function identityOf(session: Session | null): string {
  return session ? `${session.userId}|${session.scope}|${session.tenantId ?? ''}` : '';
}

/**
 * Página de roles de sistema y personalizados (FE-05-001, acciones FE-05-007, formulario FE-05-002).
 * Muestra la tabla solo si el contexto efectivo incluye el permiso de lectura de roles de su ámbito
 * (`roles:read` en tenant, `platform-roles:read` en plataforma, §11.2). Crear/Editar/Eliminar dependen de
 * `roles:create`/`roles:update`/`roles:delete`; §11 no define claves de plataforma para ellos, así que en
 * plataforma la pantalla es de solo lectura. Todo es control de UX: el backend autoriza cada petición.
 */
export function RolesPage() {
  const effective = useEffectivePermissions();
  const { session } = useSession();
  const identity = identityOf(session);
  const [openForm, setOpenForm] = useState<{ identity: string; target: FormTarget } | null>(null);
  const has = (permission: PermissionKey | null) => permission !== null && effective.can(permission);

  // Aislamiento de sesión: un formulario abierto con otra identidad se descarta.
  const target = openForm && openForm.identity === identity ? openForm.target : null;
  const open = (next: FormTarget) => setOpenForm({ identity, target: next });
  const close = () => setOpenForm(null);

  let content;
  let headerAction = null;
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
    const scope = effective.data.scope;
    const canCreate = has(rolesCreatePermission(scope));
    const canEdit = has(rolesUpdatePermission(scope));
    // Sin el permiso correspondiente el formulario no está disponible (criterio 3).
    const form =
      target?.mode === 'create' && canCreate ? (
        <RoleForm key="create" onCancel={close} onSaved={close} />
      ) : target?.mode === 'edit' && canEdit && isRoleMutable(target.role) ? (
        <RoleForm key={`edit-${target.role.id}`} role={target.role} onCancel={close} onSaved={close} />
      ) : null;
    if (canCreate && target?.mode !== 'create') {
      headerAction = (
        <Button type="button" onClick={() => open({ mode: 'create' })}>
          <Plus aria-hidden="true" />
          Nuevo rol
        </Button>
      );
    }
    content = (
      <>
        {form}
        <RolesTable
          canEdit={canEdit}
          canDelete={has(rolesDeletePermission(scope))}
          onEditRole={(role) => open({ mode: 'edit', role })}
        />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Roles</h1>
          <p className="text-sm text-muted-foreground">Roles de sistema (protegidos) y roles personalizados de tu ámbito.</p>
        </div>
        {headerAction}
      </header>
      {content}
    </div>
  );
}
