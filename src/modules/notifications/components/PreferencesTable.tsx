import { useId } from 'react';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/components/table';
import type { NotificationPreference } from '../api/types';
import { isAllowed, preferenceId, type PreferenceDraft } from '../hooks/preference-changes';
import { channelLabel, eventTypeLabel } from './labels';

export const CRITICAL_REASON = 'Obligatorio: este mensaje siempre se envía y no se puede desactivar.';

const SWITCH_CLASS =
  'relative h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full border border-input bg-muted outline-none transition-colors ' +
  'before:absolute before:top-1/2 before:left-0.5 before:size-3.5 before:-translate-y-1/2 before:rounded-full before:bg-foreground ' +
  'before:transition-transform checked:border-primary checked:bg-primary checked:before:translate-x-4 checked:before:bg-primary-foreground ' +
  'focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 ' +
  'motion-reduce:transition-none motion-reduce:before:transition-none';

interface PreferenceRowProps {
  preference: NotificationPreference;
  allowed: boolean;
  disabled: boolean;
  onChange: (allowed: boolean) => void;
}

function PreferenceRow({ preference, allowed, disabled, onChange }: PreferenceRowProps) {
  const reasonId = useId();
  const { critical } = preference;
  const eventType = eventTypeLabel(preference.eventType);
  const channel = channelLabel(preference.channel);
  return (
    <TableRow>
      <TableCell className="whitespace-normal">
        <span className="font-medium">{eventType}</span>
        {critical ? (
          <p id={reasonId} className="text-sm text-muted-foreground">
            {CRITICAL_REASON}
          </p>
        ) : null}
      </TableCell>
      <TableCell>{channel}</TableCell>
      <TableCell>
        <input
          type="checkbox"
          role="switch"
          className={SWITCH_CLASS}
          aria-label={`Recibir «${eventType}» por ${channel}`}
          aria-describedby={critical ? reasonId : undefined}
          checked={allowed}
          disabled={critical || disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
      </TableCell>
    </TableRow>
  );
}

export interface PreferencesTableProps {
  preferences: readonly NotificationPreference[];
  draft: PreferenceDraft;
  disabled: boolean;
  onChange: (preference: NotificationPreference, allowed: boolean) => void;
}

/** Una fila por combinación de tipo de evento y canal (§12.1). Qué es crítico lo dice el servidor. */
export function PreferencesTable({ preferences, draft, disabled, onChange }: PreferencesTableProps) {
  return (
    <Table>
      <TableCaption className="sr-only">Preferencias por tipo de mensaje y canal</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Tipo de mensaje</TableHead>
          <TableHead scope="col">Canal</TableHead>
          <TableHead scope="col">Recibir</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {preferences.map((preference) => (
          <PreferenceRow
            key={preferenceId(preference)}
            preference={preference}
            allowed={isAllowed(preference, draft)}
            disabled={disabled}
            onChange={(allowed) => onChange(preference, allowed)}
          />
        ))}
      </TableBody>
    </Table>
  );
}
