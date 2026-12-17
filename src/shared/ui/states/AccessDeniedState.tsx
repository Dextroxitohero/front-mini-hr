import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { StatePanel } from './StatePanel';

export interface AccessDeniedStateProps {
  title?: string;
  description?: ReactNode;
  /** Acción de salida (p. ej. enlace "Volver al inicio"). */
  action?: ReactNode;
  className?: string;
}

/**
 * Estado de acceso restringido (403 FORBIDDEN del contrato). No revela si el recurso existe:
 * los recursos de otro tenant llegan como 404 y se muestran con EmptyState/ErrorState.
 */
export function AccessDeniedState({
  title = 'Acceso restringido',
  description = 'No tienes permiso para ver esta sección. Si crees que es un error, contacta a tu administrador.',
  action,
  className,
}: AccessDeniedStateProps) {
  return <StatePanel icon={ShieldAlert} role="alert" title={title} description={description} actions={action} className={className} />;
}
