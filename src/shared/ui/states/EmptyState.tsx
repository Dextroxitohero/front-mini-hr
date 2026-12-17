import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { StatePanel } from './StatePanel';

export interface EmptyStateProps {
  title?: string;
  description?: ReactNode;
  /** Acción principal sugerida (p. ej. "Crear empleado"). */
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  title = 'No hay información para mostrar',
  description,
  action,
  className,
}: EmptyStateProps) {
  return <StatePanel icon={Inbox} role="status" title={title} description={description} actions={action} className={className} />;
}
