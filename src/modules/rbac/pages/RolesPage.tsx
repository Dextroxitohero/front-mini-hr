import { toApiError } from '@/shared/api/query';
import { AccessDeniedState, ErrorState, LoadingState } from '@/shared/ui/states';
import { rolesReadPermission } from '../api/types';
import { useEffectivePermissions } from '../hooks/useEffectivePermissions';
import { RolesTable } from './RolesTable';

/**
 * Página de roles de sistema y personalizados (FE-05-001). Muestra la tabla solo si el contexto
 * efectivo incluye el permiso de lectura de roles de su ámbito (`roles:read` en tenant,
 * `platform-roles:read` en plataforma, §11.2); es control de UX, el backend autoriza cada petición.
 */
export function RolesPage() {
  const effective = useEffectivePermissions();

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
    content = <RolesTable />;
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
