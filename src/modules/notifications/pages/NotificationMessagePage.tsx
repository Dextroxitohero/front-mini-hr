import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useSessionTimeZone } from '@/modules/rbac';
import type { ApiError, IsoInstant } from '@/shared/api';
import { LocalDateTime } from '@/shared/datetime';
import { Button } from '@/shared/ui/components/button';
import { AccessDeniedState, ErrorState, LoadingState } from '@/shared/ui/states';
import type { NotificationMessage } from '../api/types';
import { RECIPIENT_UNAVAILABLE, channelLabel, eventTypeLabel } from '../components/labels';
import { NotificationsReadGate } from '../components/NotificationsReadGate';
import { NotificationStatus } from '../components/NotificationStatus';
import { RetryMessage, type RetryMessageProps } from '../components/RetryMessage';
import { useNotificationMessage } from '../hooks/useNotificationMessage';
import { historySearch, readHistoryFilters } from './history-filters';
import { NOTIFICATIONS_HISTORY_PATH } from './paths';

function MessageFields({ message }: { message: NotificationMessage }) {
  const timeZone = useSessionTimeZone();
  const instant = (value: IsoInstant | null) =>
    value === null ? 'Sin registro' : <LocalDateTime instant={value} timeZone={timeZone} timeStyle="medium" />;
  // Lista cerrada de campos de §12.1: nada más de la respuesta se muestra.
  const fields: readonly [string, ReactNode][] = [
    ['Estado', <NotificationStatus status={message.status} retryable={message.retryable} />],
    ['Tipo de evento', eventTypeLabel(message.eventType)],
    ['Plantilla', `${message.templateCode} · v${message.templateVersion}`],
    ['Canal', channelLabel(message.channel)],
    ['Destinatario', message.recipient ?? RECIPIENT_UNAVAILABLE],
    ['Intentos', message.attempts],
    ['Creado', instant(message.createdAt)],
    ['Enviado', instant(message.sentAt)],
    ['Entregado', instant(message.deliveredAt)],
  ];
  return (
    <>
      <p className="text-sm text-muted-foreground">Fechas en la zona horaria {timeZone}.</p>
      <dl className="flex flex-col gap-3 rounded-md border p-4">
        {fields.map(([term, value]) => (
          <div key={term} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
            <dt className="text-sm text-muted-foreground sm:w-48 sm:shrink-0">{term}</dt>
            <dd className="text-sm break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

interface MessageDetailProps {
  messageId: string;
  focusTarget: RefObject<HTMLElement | null>;
  retryError: RetryMessageProps['error'];
  onRetryError: RetryMessageProps['onError'];
}

function MessageDetail({ messageId, focusTarget, retryError, onRetryError }: MessageDetailProps) {
  const { message, error, isPending, isFetching, isForbidden, isNotFound, refetch } = useNotificationMessage(messageId);

  if (isPending) {
    return <LoadingState label="Cargando el mensaje…" />;
  }
  if (isForbidden) {
    return <AccessDeniedState description="No tienes permiso para ver las notificaciones." />;
  }
  if (error && isNotFound) {
    // El mismo texto para un id inexistente, de otro tenant o fuera de alcance (§11.5).
    return <ErrorState title="No encontrado" description="No encontramos el mensaje que buscas." requestId={error.requestId} />;
  }
  return (
    <>
      {error && !isFetching ? (
        <ErrorState
          title={message ? 'No pudimos actualizar el mensaje' : 'No pudimos cargar el mensaje'}
          description={error.message}
          requestId={error.requestId}
          onRetry={() => {
            // El botón desaparece al reintentar: sin esto el foco caería en `<body>`.
            focusTarget.current?.focus();
            void refetch({ cancelRefetch: false });
          }}
        />
      ) : null}
      {error && isFetching ? <LoadingState label="Actualizando el mensaje…" /> : null}
      {message ? (
        <>
          <RetryMessage message={message} error={retryError} onError={onRetryError} focusTarget={focusTarget} />
          <MessageFields message={message} />
        </>
      ) : null}
    </>
  );
}

/** Detalle de un mensaje (FE-07-003), con «Reintentar» (FE-07-004): solo los metadatos de §12.1, nunca el cuerpo. */
export function NotificationMessagePage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const messageId = useParams<'messageId'>().messageId!;
  const [searchParams] = useSearchParams();
  // Con su id: el error de un mensaje no se muestra en otro.
  const [retryFailure, setRetryFailure] = useState<{ messageId: string; error: ApiError | null } | null>(null);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          Detalle del mensaje
        </h1>
        <Button asChild variant="outline">
          <Link to={`${NOTIFICATIONS_HISTORY_PATH}${historySearch(readHistoryFilters(searchParams))}`}>
            <ArrowLeft aria-hidden="true" />
            Volver al historial
          </Link>
        </Button>
      </header>
      <NotificationsReadGate focusTarget={headingRef}>
        <MessageDetail
          key={messageId}
          messageId={messageId}
          focusTarget={headingRef}
          retryError={retryFailure?.messageId === messageId ? retryFailure.error : null}
          onRetryError={(error) => setRetryFailure({ messageId, error })}
        />
      </NotificationsReadGate>
    </div>
  );
}
