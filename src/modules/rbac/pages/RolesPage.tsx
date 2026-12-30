import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { toApiError } from '@/shared/api/query';
import { Button } from '@/shared/ui/components/button';
import { AccessDeniedState, ErrorState, LoadingState } from '@/shared/ui/states';
import {
  permissionsReadPermission,
  roleAssignmentsReadPermission,
  rolesCreatePermission,
  rolesDeletePermission,
  rolesReadPermission,
  rolesUpdatePermission,
  type PermissionKey,
  type Role,
} from '../api/types';
import { MembershipRolesSection } from '../components/MembershipRolesSection';
import { RoleForm } from '../components/RoleForm';
import { RolePermissionsPanel } from '../components/RolePermissionsPanel';
import { useMembershipOptions } from '../context/membership-options-context';
import { useEffectivePermissions } from '../hooks/useEffectivePermissions';
import { isRoleMutable } from '../hooks/useRoleMutations';
import { useSessionIdentity } from '../hooks/useSessionIdentity';
import { RolesTable } from './RolesTable';

/** Panel abierto: crear, editar un rol concreto o ver/editar sus permisos (FE-05-003). */
type FormTarget = { mode: 'create' } | { mode: 'edit'; role: Role } | { mode: 'permissions'; role: Role };

/**
 * Página de roles de sistema y personalizados (FE-05-001, acciones FE-05-007, formulario FE-05-002,
 * matriz de permisos FE-05-003, que además exige el permiso de lectura del catálogo).
 * Muestra la tabla solo si el contexto efectivo incluye el permiso de lectura de roles de su ámbito
 * (`roles:read` en tenant, `platform-roles:read` en plataforma, §11.2). Crear/Editar/Eliminar dependen de
 * `roles:create`/`roles:update`/`roles:delete`; §11 no define claves de plataforma para ellos, así que en
 * plataforma la pantalla es de solo lectura. La asignación de roles a membresías (FE-05-004) exige
 * `role-assignments:read` y que haya membresías que elegir. Todo es control de UX: el backend autoriza cada petición.
 */
export function RolesPage() {
  const effective = useEffectivePermissions();
  const identity = useSessionIdentity();
  const memberships = useMembershipOptions();
  const [openForm, setOpenForm] = useState<{ identity: string; target: FormTarget } | null>(null);
  const has = (permission: PermissionKey | null) => permission !== null && effective.can(permission);

  // Aislamiento de sesión: un formulario abierto con otra identidad se descarta.
  const target = openForm && openForm.identity === identity ? openForm.target : null;
  const open = (next: FormTarget) => setOpenForm({ identity, target: next });
  const close = () => setOpenForm(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const permissionsTrigger = useRef<HTMLButtonElement | null>(null);
  const previousPanel = useRef<FormTarget['mode'] | null>(null);

  const openPermissions = (role: Role, trigger: HTMLButtonElement) => {
    permissionsTrigger.current = trigger;
    open({ mode: 'permissions', role });
  };

  let form = null;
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
    // La matriz necesita el catálogo (`GET /permissions`): sin su permiso de lectura no se ofrece.
    const canViewPermissions = has(permissionsReadPermission(scope));
    // Sin el permiso correspondiente el formulario no está disponible (criterio 3).
    form =
      target?.mode === 'create' && canCreate ? (
        <RoleForm key="create" onCancel={close} onSaved={close} />
      ) : target?.mode === 'edit' && canEdit && isRoleMutable(target.role) ? (
        <RoleForm key={`edit-${target.role.id}`} role={target.role} onCancel={close} onSaved={close} />
      ) : target?.mode === 'permissions' && canViewPermissions ? (
        <RolePermissionsPanel
          key={`permissions-${target.role.id}`}
          roleId={target.role.id}
          roleName={target.role.name}
          canEdit={canEdit}
          actorPermissions={effective.data.permissions}
          onClose={close}
        />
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
          onViewPermissions={canViewPermissions ? openPermissions : undefined}
        />
        {memberships.length > 0 && has(roleAssignmentsReadPermission(scope)) ? (
          <MembershipRolesSection key={identity} memberships={memberships} />
        ) : null}
      </>
    );
  }

  const visiblePanel = form && target ? target.mode : null;
  useEffect(() => {
    const closedPermissions = previousPanel.current === 'permissions' && visiblePanel === null;
    previousPanel.current = visiblePanel;
    // Al desaparecer el panel (guardar, cancelar, cerrar o perder el permiso) el foco cae en `<body>`: vuelve al
    // botón que lo abrió o, si ya no existe, al título. Si el usuario ya está en otro control, no se le quita.
    if (closedPermissions && (document.activeElement === null || document.activeElement === document.body)) {
      const trigger = permissionsTrigger.current;
      (trigger?.isConnected ? trigger : headingRef.current)?.focus();
    }
  }, [visiblePanel]);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
            Roles
          </h1>
          <p className="text-sm text-muted-foreground">Roles de sistema (protegidos) y roles personalizados de tu ámbito.</p>
        </div>
        {headerAction}
      </header>
      {content}
    </div>
  );
}
