import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { UserMinus } from 'lucide-react';
import type { ApiError } from '@/shared/api';
import { toApiError } from '@/shared/api/query';
import { Can, usePermission } from '@/shared/auth';
import { Button } from '@/shared/ui/components/button';
import { Label } from '@/shared/ui/components/label';
import { ConfirmDialog } from '@/shared/ui/confirm';
import { AccessDeniedState, EmptyState, ErrorState, LoadingState } from '@/shared/ui/states';
import { notify } from '@/shared/ui/toast';
import type { AuthorizationContext, PermissionKey, Role } from '../api/types';
import { usePermissionsGate } from '../hooks/usePermissionsGate';
import { useRbacPermissionKeys } from '../hooks/useRbacPermissionKeys';
import { useAssignRole, useRevokeRole, useRoleAssignments } from '../hooks/useRoleAssignments';
import { useRolePermissions } from '../hooks/useRolePermissions';
import { useRolesList } from '../hooks/useRolesList';
import { useSessionIdentity } from '../hooks/useSessionIdentity';
import { NativeSelect } from './NativeSelect';
import { PermissionsErrorState } from './PermissionsErrorState';
import { RoleTypeBadge } from './RoleTypeBadge';
import { listAssignableRoles, missingPermissions, roleAssignmentErrorMessage } from './role-assignment-model';

export interface MembershipRolesPanelProps {
  /** Id opaco de la membresía (§11.1). Lo aporta quien monta el panel; aquí no se listan ni buscan usuarios. */
  membershipId: string;
  /** Nombre para mostrar de la persona o membresía. */
  membershipLabel: string;
}

/**
 * Roles de una membresía (FE-05-004): ver, asignar y revocar. Se puede montar desde cualquier pantalla dentro de
 * `RbacApiProvider`: comprueba por sí mismo `role-assignments:read|create|delete`. Es solo UX: el backend vuelve a
 * autorizar y a aplicar las reglas 2, 5 y 6.
 */
export function MembershipRolesPanel({ membershipId, membershipLabel }: MembershipRolesPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const effective = usePermissionsGate();
  const canRead = usePermission(useRbacPermissionKeys().roleAssignmentsRead);
  const identity = useSessionIdentity();

  let content;
  if (effective.status === 'pending') {
    content = <LoadingState label="Cargando permisos…" />;
  } else if (effective.status === 'error') {
    content = <PermissionsErrorState error={effective} focusTarget={containerRef} />;
  } else if (!canRead) {
    content = <AccessDeniedState description="No tienes permiso para ver los roles de esta membresía." />;
  } else {
    content = (
      // La `key` descarta selección, confirmación y errores si cambia la identidad de sesión o la membresía.
      <MembershipRoles
        key={`${identity}|${membershipId}`}
        membershipId={membershipId}
        membershipLabel={membershipLabel}
        context={effective.context}
      />
    );
  }
  return (
    // Existe en todos los estados: recibe el foco al reintentar y lo mantiene cuando llega el resultado.
    <div ref={containerRef} role="group" aria-label={`Roles de ${membershipLabel}`} tabIndex={-1} className="outline-none">
      {content}
    </div>
  );
}

interface MembershipRolesProps extends MembershipRolesPanelProps {
  context: AuthorizationContext;
}

function MembershipRoles({ membershipId, membershipLabel, context }: MembershipRolesProps) {
  const keys = useRbacPermissionKeys();
  const canReadRoles = usePermission(keys.rolesRead);
  const canRevoke = usePermission(keys.roleAssignmentsDelete);

  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const assignments = useRoleAssignments(membershipId);
  const rolesList = useRolesList(undefined, { enabled: canReadRoles });
  const revokeRole = useRevokeRole();
  const [roleToRevoke, setRoleToRevoke] = useState<{ id: string; name: string } | null>(null);
  const [failure, setFailure] = useState<{ title: string; error: ApiError } | null>(null);
  /** Botón «Revocar» que abrió el diálogo; `null` tras revocar, porque desaparece con el rol. */
  const revokeTrigger = useRef<HTMLButtonElement | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      // Si cambia la sesión o la membresía con una petición en vuelo, su resultado se ignora.
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    // Tras un rechazo (p. ej. NOT_FOUND) se refrescan los datos y el botón que ya había recuperado el foco puede
    // desaparecer: pasa al título. Si el usuario ya está en otro control, no se le quita.
    if (failure && revokeTrigger.current?.isConnected === false && document.activeElement === document.body) {
      revokeTrigger.current = null;
      headingRef.current?.focus();
    }
  }, [failure, assignments.data, canRevoke]);

  const confirmRevoke = async () => {
    if (!roleToRevoke) {
      return;
    }
    setFailure(null);
    try {
      await revokeRole.mutateAsync({ membershipId, roleId: roleToRevoke.id });
      if (mounted.current) {
        revokeTrigger.current = null;
        notify.success('Rol revocado', `«${roleToRevoke.name}» ya no está asignado a ${membershipLabel}.`);
      }
    } catch (raw) {
      if (mounted.current) {
        setFailure({ title: `No se pudo revocar «${roleToRevoke.name}»`, error: toApiError(raw) });
      }
    }
  };

  let content;
  if (assignments.data) {
    const items = assignments.data.items;
    content = (
      <>
        {items.length === 0 ? (
          <EmptyState title="Sin roles asignados" description="Esta membresía todavía no tiene roles." />
        ) : (
          <ul aria-label={`Roles asignados a ${membershipLabel}`} className="flex flex-col divide-y rounded-md border">
            {items.map(({ roleId }) => (
              <AssignedRole
                key={roleId}
                roleId={roleId}
                role={rolesList.roles.find((role) => role.id === roleId)}
                // Solo se pide el detalle de un rol que no aparece en las páginas ya cargadas de la lista.
                lookUp={canReadRoles && !rolesList.isPending}
                onRevoke={
                  canRevoke
                    ? (name, trigger) => {
                        revokeTrigger.current = trigger;
                        setRoleToRevoke({ id: roleId, name });
                      }
                    : undefined
                }
              />
            ))}
          </ul>
        )}
        <Can permission={keys.roleAssignmentsCreate}>
          <Can
            permission={keys.rolesRead}
            fallback={
              <p className="text-sm text-muted-foreground">Para asignar roles necesitas también permiso para ver los roles.</p>
            }
          >
            <AssignRoleForm
              membershipId={membershipId}
              membershipLabel={membershipLabel}
              options={listAssignableRoles(rolesList.roles, items, context)}
              rolesList={rolesList}
              actorPermissions={context.permissions}
              onStart={() => setFailure(null)}
              onAssigned={() => headingRef.current?.focus()}
              onFailed={(roleName, error) => setFailure({ title: `No se pudo asignar «${roleName}»`, error })}
            />
          </Can>
        </Can>
      </>
    );
  } else if (assignments.isError) {
    const error = toApiError(assignments.error);
    content =
      error.code === 'FORBIDDEN' ? (
        <AccessDeniedState description="No tienes permiso para ver los roles de esta membresía." />
      ) : (
        <ErrorState
          title="No pudimos cargar los roles asignados"
          description={roleAssignmentErrorMessage(error)}
          requestId={error.requestId}
          onRetry={() => void assignments.refetch()}
        />
      );
  } else {
    content = <LoadingState label="Cargando roles asignados…" />;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      <h3 id={headingId} ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
        {`Roles de ${membershipLabel}`}
      </h3>
      {failure ? (
        <ErrorState
          title={failure.title}
          description={roleAssignmentErrorMessage(failure.error)}
          requestId={failure.error.requestId}
        />
      ) : null}
      {content}
      <ConfirmDialog
        open={roleToRevoke !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRoleToRevoke(null);
          }
        }}
        title={roleToRevoke ? `¿Revocar el rol «${roleToRevoke.name}»?` : 'Revocar rol'}
        description={`${membershipLabel} perderá los permisos que le da este rol.`}
        confirmLabel="Revocar"
        destructive
        onConfirm={confirmRevoke}
        returnFocus={() => (revokeTrigger.current?.isConnected ? revokeTrigger.current : headingRef.current)}
      />
    </section>
  );
}

interface AssignedRoleProps {
  roleId: string;
  role: Role | undefined;
  lookUp: boolean;
  /** `trigger` es el botón pulsado, para devolverle el foco al cerrar el diálogo. */
  onRevoke?: (roleName: string, trigger: HTMLButtonElement) => void;
}

function AssignedRole({ roleId, role: listed, lookUp, onRevoke }: AssignedRoleProps) {
  const detail = useRolePermissions(roleId, { enabled: lookUp && !listed });
  const role = listed ?? detail.data;
  // Sin datos del rol se muestra su id opaco: la asignación existe y debe poder verse y revocarse.
  const name = role?.name ?? roleId;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{name}</span>
        {role ? <RoleTypeBadge type={role.type} /> : null}
      </span>
      {onRevoke ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive"
          aria-label={`Revocar rol ${name}`}
          onClick={(event) => onRevoke(name, event.currentTarget)}
        >
          <UserMinus aria-hidden="true" />
          <span aria-hidden="true">Revocar</span>
        </Button>
      ) : null}
    </li>
  );
}

interface AssignRoleFormProps extends MembershipRolesPanelProps {
  options: readonly Role[];
  rolesList: ReturnType<typeof useRolesList>;
  actorPermissions: readonly PermissionKey[];
  onStart: () => void;
  onAssigned: () => void;
  onFailed: (roleName: string, error: ApiError) => void;
}

/**
 * La lista de roles no trae `permissionKeys` (§11.1), así que el escalamiento se comprueba con el detalle del rol
 * elegido, en vez de pedir el de todos. Hasta conocerlo, «Asignar» está deshabilitado.
 */
function AssignRoleForm({
  membershipId,
  membershipLabel,
  options,
  rolesList,
  actorPermissions,
  onStart,
  onAssigned,
  onFailed,
}: AssignRoleFormProps) {
  const selectId = useId();
  const hintId = useId();
  const [selectedId, setSelectedId] = useState('');
  const assignRole = useAssignRole();
  const submitting = useRef(false);
  const mounted = useRef(true);
  const selected = options.find((role) => role.id === selectedId);
  const detail = useRolePermissions(selected?.id ?? '', { enabled: selected !== undefined });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  if (rolesList.roles.length === 0 && rolesList.isPending) {
    return <LoadingState label="Cargando roles disponibles…" />;
  }
  if (rolesList.isError) {
    const error = toApiError(rolesList.error);
    return (
      <ErrorState
        title="No pudimos cargar los roles disponibles"
        description={error.message}
        requestId={error.requestId}
        onRetry={() => void (rolesList.isFetchNextPageError ? rolesList.fetchNextPage() : rolesList.refetch())}
      />
    );
  }

  const missing = detail.data ? missingPermissions(detail.data.permissionKeys, actorPermissions) : [];
  const isSaving = assignRole.isPending;
  const canSubmit = selected !== undefined && detail.data !== undefined && missing.length === 0 && !isSaving;
  let hint = null;
  if (selected && missing.length > 0) {
    hint = `No puedes asignar este rol: incluye permisos que no posees (${missing.join(', ')}).`;
  } else if (selected && !detail.data && !detail.isError) {
    hint = 'Comprobando los permisos del rol…';
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || !canSubmit) {
      return;
    }
    submitting.current = true;
    onStart();
    try {
      await assignRole.mutateAsync({ membershipId, role: detail.data });
      if (mounted.current) {
        setSelectedId('');
        notify.success('Rol asignado', `«${selected.name}» se asignó a ${membershipLabel}.`);
        onAssigned();
      }
    } catch (raw) {
      if (mounted.current) {
        onFailed(selected.name, toApiError(raw));
      }
    } finally {
      submitting.current = false;
    }
  };

  const detailError = selected && !detail.data && detail.isError ? toApiError(detail.error) : null;
  return (
    <form
      aria-label={`Asignar un rol a ${membershipLabel}`}
      aria-busy={isSaving || undefined}
      className="flex flex-col gap-3"
      onSubmit={(event) => void submit(event)}
    >
      {options.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay más roles para asignar.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex w-full max-w-sm flex-col gap-2">
            <Label htmlFor={selectId}>Rol para asignar</Label>
            <NativeSelect
              id={selectId}
              value={selected ? selectedId : ''}
              onChange={setSelectedId}
              placeholder="Elige un rol"
              options={options.map(({ id, name }) => ({ value: id, label: name }))}
              disabled={isSaving}
              aria-describedby={hint ? hintId : undefined}
            />
          </div>
          <Button type="submit" disabled={!canSubmit} aria-describedby={hint ? hintId : undefined}>
            {isSaving ? 'Asignando…' : 'Asignar rol'}
          </Button>
        </div>
      )}
      <p id={hintId} role="status" className="text-sm text-muted-foreground empty:hidden">
        {hint}
      </p>
      {detailError ? (
        <ErrorState
          title="No pudimos comprobar los permisos del rol"
          description={roleAssignmentErrorMessage(detailError)}
          requestId={detailError.requestId}
          onRetry={() => void detail.refetch()}
        />
      ) : null}
      {rolesList.hasNextPage ? (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void rolesList.fetchNextPage()}
            disabled={rolesList.isFetchingNextPage}
          >
            {rolesList.isFetchingNextPage ? 'Cargando…' : 'Cargar más roles'}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
