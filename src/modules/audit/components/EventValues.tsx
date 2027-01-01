import { CircleCheck, CircleHelp, CircleX, Copy } from 'lucide-react';
import { Button } from '@/shared/ui/components/button';
import { cn } from '@/shared/ui/lib/utils';
import { notify } from '@/shared/ui/toast';
import type { AuditEvent } from '../api/types';
import { NO_VALUE, actorTypeLabel, knownActionLabel, outcomeLabel, resourceTypeLabel } from './labels';

/** Id o código, tal cual: no hay endpoint que lo resuelva a un nombre. */
export function Code({ value }: { value: string | null }) {
  return value === null ? <>{NO_VALUE}</> : <code className="font-mono text-xs break-all">{value}</code>;
}

export function AuditActor({ actor }: Pick<AuditEvent, 'actor'>) {
  return (
    <>
      {actorTypeLabel(actor.type)} <Code value={actor.id} />
    </>
  );
}

export function AuditResource({ resourceType, resourceId }: Pick<AuditEvent, 'resourceType' | 'resourceId'>) {
  return (
    <>
      {resourceTypeLabel(resourceType)} <Code value={resourceId} />
    </>
  );
}

/** Etiqueta del catálogo y código; una acción desconocida, solo el código. */
export function AuditActionName({ action }: Pick<AuditEvent, 'action'>) {
  const label = knownActionLabel(action);
  return (
    <>
      {label ? `${label} ` : null}
      <Code value={action} />
    </>
  );
}

/** El significado lo da el texto; el icono y el color solo acompañan. */
export function AuditOutcome({ outcome, reason }: Pick<AuditEvent, 'outcome' | 'reason'>) {
  const isDenied = outcome === 'denied';
  const Icon = isDenied ? CircleX : outcome === 'succeeded' ? CircleCheck : CircleHelp;
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
          isDenied ? 'border-destructive/40 bg-destructive/10' : 'border-border bg-muted',
        )}
      >
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
        {outcomeLabel(outcome)}
      </span>
      {reason ? (
        <span className="text-xs text-muted-foreground">
          Motivo: <Code value={reason} />
        </span>
      ) : null}
    </span>
  );
}

/** Folio del evento (`X-Request-Id`, §4) con botón para copiarlo. */
export function CopyableRequestId({ requestId }: Pick<AuditEvent, 'requestId'>) {
  if (requestId === null) {
    return <>{NO_VALUE}</>;
  }
  const copy = async () => {
    try {
      // Sin contexto seguro `navigator.clipboard` no existe: también acaba en el `catch`.
      await navigator.clipboard.writeText(requestId);
      notify.success('Folio copiado');
    } catch {
      notify.error('No pudimos copiar el folio', { description: 'Selecciónalo y cópialo a mano.' });
    }
  };
  return (
    <span className="inline-flex items-center gap-1">
      <code className="font-mono text-xs break-all select-all">{requestId}</code>
      <Button type="button" variant="ghost" size="icon" aria-label={`Copiar folio ${requestId}`} onClick={() => void copy()}>
        <Copy aria-hidden="true" />
      </Button>
    </span>
  );
}
