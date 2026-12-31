import { useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/shared/ui/components/button';
import { EmptyState } from '@/shared/ui/states';
import { NotificationsReadGate } from '../components/NotificationsReadGate';
import { NOTIFICATIONS_PATH } from './paths';

/** Marcador del historial (lo implementa FE-07-003), ya con su control de permiso. */
export function NotificationsHistoryPage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          Historial de notificaciones
        </h1>
        <Button asChild variant="outline">
          <Link to={NOTIFICATIONS_PATH}>
            <ArrowLeft aria-hidden="true" />
            Volver a notificaciones
          </Link>
        </Button>
      </header>
      <NotificationsReadGate focusTarget={headingRef}>
        <EmptyState title="Próximamente" description="Aquí podrás consultar los mensajes enviados y su estado." />
      </NotificationsReadGate>
    </div>
  );
}
