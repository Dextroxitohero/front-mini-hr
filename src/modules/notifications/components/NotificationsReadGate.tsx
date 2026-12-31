import type { ReactNode, RefObject } from 'react';
import { PermissionsErrorState } from '@/modules/rbac/components/PermissionsErrorState';
import { usePermissionsGate } from '@/modules/rbac/hooks/usePermissionsGate';
import { usePermission, useSession } from '@/shared/auth';
import { AccessDeniedState, LoadingState } from '@/shared/ui/states';
import { NOTIFICATIONS_PERMISSIONS } from '../api/types';

export interface NotificationsReadGateProps {
  /** Título de la página (`tabIndex={-1}`): recibe el foco al reintentar tras un error. */
  focusTarget: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * Monta `children` solo con `notifications:read` confirmado y un tenant que coincida en la sesión y en el contexto efectivo,
 * como `RolesAuditPage`. Falla cerrada: con los permisos pendientes o con error (también un `401`) no se monta nada.
 * Es control de UX: el backend autoriza cada petición.
 */
export function NotificationsReadGate({ focusTarget, children }: NotificationsReadGateProps) {
  const gate = usePermissionsGate();
  const { session } = useSession();
  const canRead = usePermission(NOTIFICATIONS_PERMISSIONS.read);

  if (gate.status === 'pending') {
    return <LoadingState label="Cargando permisos…" />;
  }
  if (gate.status === 'error') {
    return <PermissionsErrorState error={gate} focusTarget={focusTarget} />;
  }
  const tenantId = session?.scope === 'tenant' ? session.tenantId : null;
  if (!canRead || !tenantId || gate.context.tenantId !== tenantId) {
    return <AccessDeniedState description="No tienes permiso para ver las notificaciones." />;
  }
  return <>{children}</>;
}
