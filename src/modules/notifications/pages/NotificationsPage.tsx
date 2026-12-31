import { useRef } from 'react';
import { History, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/shared/ui/components/button';
import { NotificationsReadGate } from '../components/NotificationsReadGate';
import { NotificationStatus, type NotificationStatusProps } from '../components/NotificationStatus';
import { NOTIFICATIONS_HISTORY_PATH, NOTIFICATION_PREFERENCES_PATH } from './paths';

const STATUS_GUIDE: readonly (NotificationStatusProps & { meaning: string })[] = [
  { status: 'queued', meaning: 'El mensaje espera su turno para enviarse.' },
  { status: 'sent', meaning: 'El proveedor de correo aceptó el mensaje; falta confirmar la entrega.' },
  { status: 'delivered', meaning: 'El servidor de correo del destinatario recibió el mensaje.' },
  { status: 'failed', meaning: 'El mensaje no se pudo enviar y no admite otro intento.' },
  { status: 'failed', retryable: true, meaning: 'El mensaje no se pudo enviar, pero se puede volver a intentar.' },
];

/**
 * Centro de notificaciones (FE-07-001). «Mis preferencias» queda fuera del control de permiso porque solo requiere sesión (§12.4);
 * lo demás exige `notifications:read`. No pide mensajes: la lista es de FE-07-003.
 */
export function NotificationsPage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
            Notificaciones
          </h1>
          <p className="text-sm text-muted-foreground">Mensajes que el sistema envía a las personas de tu empresa.</p>
        </div>
        <Button asChild variant="outline">
          <Link to={NOTIFICATION_PREFERENCES_PATH}>
            <SlidersHorizontal aria-hidden="true" />
            Mis preferencias
          </Link>
        </Button>
      </header>
      <NotificationsReadGate focusTarget={headingRef}>
        <div>
          <Button asChild>
            <Link to={NOTIFICATIONS_HISTORY_PATH}>
              <History aria-hidden="true" />
              Historial
            </Link>
          </Button>
        </div>
        <section aria-labelledby="notification-status-guide" className="flex flex-col gap-3">
          <h2 id="notification-status-guide" className="text-lg font-semibold">
            Estados de un mensaje
          </h2>
          <dl className="flex flex-col gap-3">
            {STATUS_GUIDE.map(({ status, retryable = false, meaning }) => (
              <div key={`${status}-${retryable}`} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
                <dt className="sm:w-48 sm:shrink-0">
                  <NotificationStatus status={status} retryable={retryable} />
                </dt>
                <dd className="text-sm text-muted-foreground">{meaning}</dd>
              </div>
            ))}
          </dl>
        </section>
      </NotificationsReadGate>
    </div>
  );
}
