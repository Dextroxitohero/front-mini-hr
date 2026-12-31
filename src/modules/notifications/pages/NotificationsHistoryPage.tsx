import { useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/shared/ui/components/button';
import { NotificationFilters } from '../components/NotificationFilters';
import { QuickFilters } from '../components/QuickFilters';
import { NotificationsReadGate } from '../components/NotificationsReadGate';
import { historySearch, readHistoryFilters, type HistoryFilterName } from './history-filters';
import { NotificationMessagesTable } from './NotificationMessagesTable';
import { NOTIFICATIONS_PATH } from './paths';

/** Historial de notificaciones (FE-07-003). Los filtros viven en la URL: se pueden compartir y «Atrás» los deshace. */
export function NotificationsHistoryPage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readHistoryFilters(searchParams);

  const setFilter = (name: HistoryFilterName, value: string) => {
    // A partir de los filtros válidos: un valor ignorado no se queda en la URL.
    const next = new URLSearchParams(historySearch(filters));
    if (value) {
      next.set(name, value);
    } else {
      next.delete(name);
    }
    setSearchParams(next);
  };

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
        <QuickFilters status={filters.status} onChange={(status) => setFilter('status', status)} />
        <NotificationFilters filters={filters} onChange={setFilter} onClear={() => setSearchParams({})} />
        <NotificationMessagesTable key={historySearch(filters)} filters={filters} />
      </NotificationsReadGate>
    </div>
  );
}
