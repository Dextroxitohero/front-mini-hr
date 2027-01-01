import type { ReactNode, RefObject } from 'react';
import { PermissionsErrorState, usePermissionsGate, useSessionIdentity } from '@/modules/rbac';
import { usePermission, useSession } from '@/shared/auth';
import { AccessDeniedState, LoadingState } from '@/shared/ui/states';
import { AUDIT_PERMISSIONS } from '../api/types';
import { usePurgeUnreadableEvents } from '../hooks/audit-cache';
import { useAuditTenantId } from '../hooks/useAuditTenantId';
import { AUDIT_DENIED } from './labels';

export interface AuditReadGateProps {
  /** Título de la página (`tabIndex={-1}`): recibe el foco al reintentar tras un error. */
  focusTarget: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * Monta `children` solo con `audit:read` (tenant) o `platform-audit:read` (plataforma) confirmado, y con el ámbito y el tenant de
 * la sesión iguales a los del contexto efectivo. Falla cerrada: con los permisos pendientes o con error no se monta nada. Al perder
 * el permiso o cambiar de identidad elimina de la caché los eventos que ya no se pueden leer. Es control de UX: el backend
 * autoriza cada petición.
 */
export function AuditReadGate({ focusTarget, children }: AuditReadGateProps) {
  const gate = usePermissionsGate();
  const { session } = useSession();
  const tenantId = useAuditTenantId();
  // `usePermission` solo cuenta cada clave en su ámbito (ADR-008).
  const canRead = usePermission([AUDIT_PERMISSIONS.read, AUDIT_PERMISSIONS.platformRead], { mode: 'any' });
  const isDenied =
    gate.status === 'success' &&
    (!canRead || tenantId === undefined || gate.context.scope !== session?.scope || gate.context.tenantId !== tenantId);
  usePurgeUnreadableEvents(isDenied, useSessionIdentity());

  if (gate.status === 'pending') {
    return <LoadingState label="Cargando permisos…" />;
  }
  if (gate.status === 'error') {
    return <PermissionsErrorState error={gate} focusTarget={focusTarget} />;
  }
  if (isDenied) {
    return <AccessDeniedState description={AUDIT_DENIED} />;
  }
  return <>{children}</>;
}
