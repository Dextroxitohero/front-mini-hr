import { useRef, useState, type RefObject } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ApiError } from '@/shared/api';
import { toApiError } from '@/shared/api/query';
import { usePermission } from '@/shared/auth';
import { Button } from '@/shared/ui/components/button';
import { ConfirmDialog } from '@/shared/ui/confirm';
import { AccessDeniedState, ErrorState } from '@/shared/ui/states';
import { notify } from '@/shared/ui/toast';
import { NOTIFICATIONS_PERMISSIONS, type NotificationMessage } from '../api/types';
import { isForbiddenError } from '../hooks/message-cache';
import { useRetryNotificationMessage } from '../hooks/useRetryNotificationMessage';

function RetryErrorState({ error }: { error: ApiError }) {
  if (isForbiddenError(error)) {
    return <AccessDeniedState description="No tienes permiso para reintentar este mensaje." />;
  }
  if (error.status === 409 || error.code === 'CONFLICT') {
    return (
      <ErrorState
        title="Este mensaje ya no se puede reintentar"
        description="Su estado cambió desde que abriste el detalle."
        requestId={error.requestId}
      />
    );
  }
  return <ErrorState title="No pudimos reintentar el mensaje" description={error.message} requestId={error.requestId} />;
}

export interface RetryMessageProps {
  message: NotificationMessage;
  /** Último error al reintentar este mensaje. Lo guarda la página: tras un `403` esta vista se desmonta al recargar permisos. */
  error: ApiError | null;
  onError: (error: ApiError | null) => void;
  /** Título de la página (`tabIndex={-1}`): recibe el foco tras confirmar, porque el botón puede desaparecer. */
  focusTarget: RefObject<HTMLElement | null>;
}

/**
 * Acción «Reintentar» (FE-07-004). Solo existe con `failed`, `retryable` y `notifications:retry`, y mientras el servidor no la
 * haya negado con un `403`. Es control de UX: el backend autoriza cada petición.
 */
export function RetryMessage({ message, error, onError, focusTarget }: RetryMessageProps) {
  const canRetry = usePermission(NOTIFICATIONS_PERMISSIONS.retry);
  const { retry, isRetrying } = useRetryNotificationMessage(message.id);
  const [isConfirming, setIsConfirming] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasConfirmed = useRef(false);
  const isAvailable = message.status === 'failed' && message.retryable && canRetry && !(error && isForbiddenError(error));

  // Si la acción deja de estar disponible con el diálogo abierto, no debe reabrirse solo cuando vuelva a estarlo.
  if (isConfirming && !isAvailable) {
    setIsConfirming(false);
  }

  const confirm = async () => {
    wasConfirmed.current = true;
    onError(null);
    try {
      if (await retry()) {
        notify.success('El mensaje volvió a la cola de envío');
      }
    } catch (raw) {
      onError(toApiError(raw));
    }
  };

  return (
    <>
      {error ? <RetryErrorState error={error} /> : null}
      {isAvailable ? (
        <div>
          <Button
            ref={triggerRef}
            type="button"
            disabled={isRetrying}
            onClick={() => {
              wasConfirmed.current = false;
              setIsConfirming(true);
            }}
          >
            <RotateCcw aria-hidden="true" />
            Reintentar
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        open={isConfirming && isAvailable}
        onOpenChange={setIsConfirming}
        title="¿Reintentar el envío de este mensaje?"
        description="El mensaje volverá a la cola y se intentará enviar otra vez al mismo destinatario."
        confirmLabel="Reintentar"
        onConfirm={confirm}
        returnFocus={() => (!wasConfirmed.current && triggerRef.current?.isConnected ? triggerRef.current : focusTarget.current)}
      />
    </>
  );
}
