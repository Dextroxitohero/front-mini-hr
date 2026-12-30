import { useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router';
import { usePermission, useSession } from '@/shared/auth';
import { Button } from '@/shared/ui/components/button';
import { AccessDeniedState, LoadingState } from '@/shared/ui/states';
import { PermissionsErrorState } from '../components/PermissionsErrorState';
import { usePermissionsGate } from '../hooks/usePermissionsGate';
import { useRbacPermissionKeys } from '../hooks/useRbacPermissionKeys';
import { AuditEventsTable } from './AuditEventsTable';
import { TENANT_ROLES_PATH } from './paths';

/**
 * Auditoría de cambios de roles, permisos y asignaciones (FE-05-006), solo en tenant. Falla cerrada como `RolesPage`
 * (tabla de estados de `shared/auth/permissions.ts`): sin `audit:read` confirmado, o sin un tenant que coincida en la
 * sesión y en el contexto efectivo, la tabla no se monta y no se pide la lista. Es control de UX: el backend autoriza.
 */
export function RolesAuditPage() {
  const effective = usePermissionsGate();
  const { session } = useSession();
  const canReadAudit = usePermission(useRbacPermissionKeys().auditRead);
  const headingRef = useRef<HTMLHeadingElement>(null);

  let content;
  if (effective.status === 'pending') {
    content = <LoadingState label="Cargando permisos…" />;
  } else if (effective.status === 'error') {
    content = <PermissionsErrorState error={effective} focusTarget={headingRef} />;
  } else {
    const tenantId = session?.scope === 'tenant' ? session.tenantId : null;
    content =
      canReadAudit && tenantId && effective.context.tenantId === tenantId ? (
        <AuditEventsTable tenantId={tenantId} />
      ) : (
        <AccessDeniedState description="No tienes permiso para ver la auditoría." />
      );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
            Auditoría de roles
          </h1>
          <p className="text-sm text-muted-foreground">Cambios de roles, de sus permisos y de sus asignaciones en tu empresa.</p>
        </div>
        <Button asChild variant="outline">
          <Link to={TENANT_ROLES_PATH}>
            <ArrowLeft aria-hidden="true" />
            Volver a roles
          </Link>
        </Button>
      </header>
      {content}
    </div>
  );
}
