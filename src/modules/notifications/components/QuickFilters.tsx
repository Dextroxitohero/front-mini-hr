import { Button } from '@/shared/ui/components/button';
import type { HistoryStatus } from '../hooks/message-filters';

const QUICK_FILTERS: readonly { status: HistoryStatus; label: string }[] = [
  { status: 'queued', label: 'Pendientes' },
  { status: 'sent-delivered', label: 'Enviados' },
  { status: 'failed', label: 'Fallidos' },
  { status: 'failed-retryable', label: 'Reintentables' },
];

export interface QuickFiltersProps {
  status: HistoryStatus | undefined;
  /** Vacío quita el filtro. */
  onChange: (status: HistoryStatus | '') => void;
}

/** Atajos del filtro «Estado» (FE-07-004): escriben el mismo valor en la URL. Pulsar el activo lo quita. */
export function QuickFilters({ status, onChange }: QuickFiltersProps) {
  return (
    <div role="group" aria-label="Filtros rápidos" className="flex flex-wrap gap-2">
      {QUICK_FILTERS.map((filter) => {
        const isActive = filter.status === status;
        return (
          <Button
            key={filter.status}
            type="button"
            size="sm"
            variant={isActive ? 'default' : 'outline'}
            aria-pressed={isActive}
            onClick={() => onChange(isActive ? '' : filter.status)}
          >
            {filter.label}
          </Button>
        );
      })}
    </div>
  );
}
