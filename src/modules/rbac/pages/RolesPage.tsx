import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Can, usePermission } from '@/shared/auth';
import { Button } from '@/shared/ui/components/button';
import { AccessDeniedState, LoadingState } from '@/shared/ui/states';
import type { Role } from '../api/types';
import { MembershipRolesSection } from '../components/MembershipRolesSection';
import { PermissionsErrorState } from '../components/PermissionsErrorState';
import { RoleForm } from '../components/RoleForm';
import type { RoleFormValues } from '../components/role-form-validation';
import { RoleHistoryLink } from '../components/RoleHistoryLink';
import { RolePermissionsPanel } from '../components/RolePermissionsPanel';
import { useMembershipOptions } from '../context/membership-options-context';
import { usePermissionsGate } from '../hooks/usePermissionsGate';
import { useRbacPermissionKeys } from '../hooks/useRbacPermissionKeys';
import { isRoleMutable } from '../hooks/useRoleMutations';
import { useSessionIdentity } from '../hooks/useSessionIdentity';
import { RolesTable } from './RolesTable';

/** Panel abierto: crear, editar un rol concreto o ver/editar sus permisos (FE-05-003). */
type FormTarget = { mode: 'create' } | { mode: 'edit'; role: Role } | { mode: 'permissions'; role: Role };

interface OpenForm {
  identity: string;
  target: FormTarget;
  /**
   * Lo escrito en el formulario de rol. Vive aquí porque el formulario se desmonta si dejan de conocerse los permisos (p. ej.
   * una recarga en pausa tras invalidarlos) y se vuelve a montar al confirmarlos.
   */
  draft?: RoleFormValues;
}

const panelKey = (target: FormTarget) => (target.mode === 'create' ? 'create' : `${target.mode}-${target.role.id}`);

/**
 * Página de roles de sistema y personalizados (FE-05-001, acciones FE-05-007, formulario FE-05-002,
 * matriz de permisos FE-05-003, que además exige el permiso de lectura del catálogo).
 * Muestra la tabla solo si el contexto efectivo incluye el permiso de lectura de roles de su ámbito
 * (`roles:read` en tenant, `platform-roles:read` en plataforma, §11.2). Crear/Editar/Eliminar dependen de
 * `roles:create`/`roles:update`/`roles:delete`; §11 no define claves de plataforma para ellos, así que en
 * plataforma la pantalla es de solo lectura. La asignación de roles a membresías (FE-05-004) exige
 * `role-assignments:read` y que haya membresías que elegir. «Ver auditoría» abre el visor de 12-audit y exige
 * `audit:read` o `platform-audit:read` (FE-12-002); no se ofrece mientras se editan permisos. Todo es control de
 * UX: el backend autoriza cada petición.
 */
export function RolesPage() {
  const effective = usePermissionsGate();
  const identity = useSessionIdentity();
  const memberships = useMembershipOptions();
  const [openForm, setOpenForm] = useState<OpenForm | null>(null);
  const keys = useRbacPermissionKeys();
  const canReadRoles = usePermission(keys.rolesRead);
  const canCreate = usePermission(keys.rolesCreate);
  const canEdit = usePermission(keys.rolesUpdate);
  const canDelete = usePermission(keys.rolesDelete);
  // La matriz necesita el catálogo (`GET /permissions`): sin su permiso de lectura no se ofrece.
  const canViewPermissions = usePermission(keys.permissionsRead);

  // Aislamiento de sesión: un formulario abierto con otra identidad se descarta.
  const current = openForm && openForm.identity === identity ? openForm : null;
  const target = current?.target ?? null;
  const open = (next: FormTarget) => {
    // Volver a abrir el mismo formulario no lo reinicia, así que su borrador sigue vigente.
    const draft = target && panelKey(target) === panelKey(next) ? current?.draft : undefined;
    setOpenForm({ identity, target: next, draft });
  };
  const saveDraft = (draft: RoleFormValues) => setOpenForm((previous) => previous && { ...previous, draft });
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
  if (effective.status === 'pending') {
    content = <LoadingState label="Cargando permisos…" />;
  } else if (effective.status === 'error') {
    content = <PermissionsErrorState error={effective} focusTarget={headingRef} />;
  } else if (!canReadRoles) {
    content = <AccessDeniedState description="No tienes permiso para ver los roles." />;
  } else {
    // Sin el permiso correspondiente el formulario no está disponible (criterio 3).
    form =
      target?.mode === 'create' && canCreate ? (
        <RoleForm key={panelKey(target)} draft={current?.draft} onDraftChange={saveDraft} onCancel={close} onSaved={close} />
      ) : target?.mode === 'edit' && canEdit && isRoleMutable(target.role) ? (
        <RoleForm
          key={panelKey(target)}
          role={target.role}
          draft={current?.draft}
          onDraftChange={saveDraft}
          onCancel={close}
          onSaved={close}
        />
      ) : target?.mode === 'permissions' && canViewPermissions ? (
        <RolePermissionsPanel
          key={panelKey(target)}
          roleId={target.role.id}
          roleName={target.role.name}
          canEdit={canEdit}
          actorPermissions={effective.context.permissions}
          onClose={close}
        />
      ) : null;
    if (target?.mode !== 'create') {
      headerAction = (
        <Can permission={keys.rolesCreate}>
          <Button type="button" onClick={() => open({ mode: 'create' })}>
            <Plus aria-hidden="true" />
            Nuevo rol
          </Button>
        </Can>
      );
    }
    content = (
      <>
        {form}
        <RolesTable
          canEdit={canEdit}
          canDelete={canDelete}
          onEditRole={(role) => open({ mode: 'edit', role })}
          onViewPermissions={canViewPermissions ? openPermissions : undefined}
        />
        {memberships.length > 0 ? (
          <Can permission={keys.roleAssignmentsRead}>
            <MembershipRolesSection key={identity} memberships={memberships} />
          </Can>
        ) : null}
      </>
    );
  }

  // Salir de la página descartaría sin aviso los permisos sin guardar. El panel no dice aquí si hay cambios: se oculta mientras se
  // puedan editar. Con el panel sin cambios, su propio «Historial» sigue disponible.
  const isEditingPermissions = form !== null && target?.mode === 'permissions' && canEdit && isRoleMutable(target.role);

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
        <div className="flex flex-wrap items-center gap-2">
          {isEditingPermissions ? null : <RoleHistoryLink>Ver auditoría</RoleHistoryLink>}
          {headerAction}
        </div>
      </header>
      {content}
    </div>
  );
}
