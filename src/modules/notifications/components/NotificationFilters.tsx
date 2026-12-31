import { useId, useRef } from 'react';
import { NativeSelect } from '@/modules/rbac';
import { Button } from '@/shared/ui/components/button';
import { Label } from '@/shared/ui/components/label';
import { NOTIFICATION_CHANNELS, NOTIFICATION_EVENT_TYPES } from '../api/types';
import type { HistoryStatus, NotificationMessageFilters } from '../hooks/message-filters';
import { channelLabel, eventTypeLabel } from './labels';

const STATUS_OPTIONS: readonly { value: HistoryStatus; label: string }[] = [
  { value: 'queued', label: 'En cola' },
  { value: 'sent', label: 'Enviado' },
  { value: 'delivered', label: 'Entregado' },
  { value: 'sent-delivered', label: 'Enviado o entregado' },
  { value: 'failed', label: 'Fallido' },
  { value: 'failed-retryable', label: 'Fallido · reintentable' },
];

const FIELDS = [
  { name: 'status', label: 'Estado', all: 'Todos los estados', options: STATUS_OPTIONS },
  {
    name: 'channel',
    label: 'Canal',
    all: 'Todos los canales',
    options: NOTIFICATION_CHANNELS.map((value) => ({ value, label: channelLabel(value) })),
  },
  {
    name: 'eventType',
    label: 'Tipo de evento',
    all: 'Todos los tipos',
    options: NOTIFICATION_EVENT_TYPES.map((value) => ({ value, label: eventTypeLabel(value) })),
  },
] as const;

export interface NotificationFiltersProps {
  filters: NotificationMessageFilters;
  /** `value` vacío quita el filtro. */
  onChange: (name: keyof NotificationMessageFilters, value: string) => void;
  onClear: () => void;
}

export function NotificationFilters({ filters, onChange, onClear }: NotificationFiltersProps) {
  const id = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={groupRef} role="group" aria-label="Filtros" tabIndex={-1} className="flex flex-wrap items-end gap-4 outline-none">
      {FIELDS.map(({ name, label, all, options }) => (
        <div key={name} className="flex w-full flex-col gap-2 sm:w-56">
          <Label htmlFor={`${id}-${name}`}>{label}</Label>
          <NativeSelect
            id={`${id}-${name}`}
            value={filters[name] ?? ''}
            onChange={(value) => onChange(name, value)}
            placeholder={all}
            options={options}
          />
        </div>
      ))}
      {Object.keys(filters).length > 0 ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            // El botón desaparece: sin esto el foco caería en `<body>`.
            groupRef.current?.focus();
            onClear();
          }}
        >
          Limpiar filtros
        </Button>
      ) : null}
    </div>
  );
}
