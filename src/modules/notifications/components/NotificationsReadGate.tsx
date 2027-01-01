import type { ReactNode, RefObject } from 'react';
import { PermissionsErrorState, usePermissionsGate, useSessionIdentity } from '@/modules/rbac';
import { usePermission, useSession } from '@/shared/auth';
import { AccessDeniedState, LoadingState } from '@/shared/ui/states';
import { NOTIFICATIONS_PERMISSIONS } from '../api/types';
import { usePurgeUnreadableMessages } from '../hooks/message-cache';

export interface NotificationsReadGateProps {
  /** Título de la página (`tabIndex={-1}`): recibe el foco al reintentar tras un error. */
  focusTarget: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * Monta `children` solo con `notifications:read` confirmado y un tenant que coincida en la sesión y en el contexto efectivo,
 * como `audit/components/AuditReadGate`. Falla cerrada: con los permisos pendientes o con error (también un `401`) no se monta nada.
 * Al perder el permiso o cambiar de identidad elimina de la caché los mensajes que ya no se pueden leer.
 * Es control de UX: el backend autoriza cada petición.
 */
export function NotificationsReadGate({ focusTarget, children }: NotificationsReadGateProps) {
  const gate = usePermissionsGate();
  const { session } = useSession();
  const canRead = usePermission(NOTIFICATIONS_PERMISSIONS.read);
  const tenantId = session?.scope === 'tenant' ? session.tenantId : null;
  const isDenied = gate.status === 'success' && (!canRead || !tenantId || gate.context.tenantId !== tenantId);
  usePurgeUnreadableMessages(isDenied, useSessionIdentity());

  if (gate.status === 'pending') {
    return <LoadingState label="Cargando permisos…" />;
  }
  if (gate.status === 'error') {
    return <PermissionsErrorState error={gate} focusTarget={focusTarget} />;
  }
  if (isDenied) {
    return <AccessDeniedState description="No tienes permiso para ver las notificaciones." />;
  }
  return <>{children}</>;
}
