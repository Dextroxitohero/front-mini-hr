import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/components/button';
import { StatePanel } from './StatePanel';

export interface ErrorStateProps {
  title?: string;
  /** Mensaje seguro para mostrar (p. ej. `error.message` del envelope del contrato). Nunca trazas. */
  description?: ReactNode;
  /** `requestId` del envelope / cabecera X-Request-Id, para que soporte pueda rastrear el error. */
  requestId?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = 'Algo salió mal',
  description = 'No pudimos completar la operación. Intenta de nuevo en unos momentos.',
  requestId,
  onRetry,
  retryLabel = 'Reintentar',
  className,
}: ErrorStateProps) {
  return (
    <StatePanel
      icon={TriangleAlert}
      role="alert"
      title={title}
      description={description}
      className={className}
      actions={
        onRetry ? (
          <Button type="button" variant="outline" onClick={onRetry}>
            {retryLabel}
          </Button>
        ) : undefined
      }
    >
      {requestId ? (
        <p className="text-xs text-muted-foreground">
          Folio de soporte: <code className="font-mono select-all">{requestId}</code>
        </p>
      ) : null}
    </StatePanel>
  );
}
