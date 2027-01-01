import { useRef, type ReactNode, type RefObject } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useSessionTimeZone } from '@/modules/rbac';
import { LocalDateTime } from '@/shared/datetime';
import { Button } from '@/shared/ui/components/button';
import { DataTable, type DataTableColumn } from '@/shared/ui/data-table';
import { AccessDeniedState, ErrorState, LoadingState } from '@/shared/ui/states';
import type { AuditChange, AuditEvent } from '../api/types';
import { AuditReadGate } from '../components/AuditReadGate';
import { AuditActionName, AuditActor, AuditOutcome, AuditResource, Code, CopyableRequestId } from '../components/EventValues';
import { AUDIT_DENIED, CHANGE_LABELS, auditErrorTexts } from '../components/labels';
import { useAuditFilters } from '../hooks/useAuditFilters';
import { useAuditLogEvent } from '../hooks/useAuditLogEvent';

type ChangeRow = AuditChange & { key: string };

const CHANGE_COLUMNS: readonly DataTableColumn<ChangeRow>[] = [
  { id: 'field', header: 'Campo', cell: ({ field }) => <Code value={field} /> },
  { id: 'change', header: 'Cambio', cell: ({ change }) => CHANGE_LABELS[change] },
];

function EventFields({ event }: { event: AuditEvent }) {
  const timeZone = useSessionTimeZone();
  // Lista cerrada de campos de §13.1: nada más de la respuesta se muestra.
  const fields: readonly [string, ReactNode][] = [
    ['Id del evento', <Code value={event.id} />],
    ['Fecha', <LocalDateTime instant={event.occurredAt} timeZone={timeZone} timeStyle="medium" />],
    ['Actor', <AuditActor actor={event.actor} />],
    ['Acción', <AuditActionName action={event.action} />],
    ['Recurso', <AuditResource resourceType={event.resourceType} resourceId={event.resourceId} />],
    ['Resultado', <AuditOutcome outcome={event.outcome} reason={event.reason} />],
    ['Tenant', <Code value={event.tenantId} />],
    ['Empresa', <Code value={event.companyId} />],
    ['Folio (requestId)', <CopyableRequestId requestId={event.requestId} />],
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
      <section aria-labelledby="audit-event-changes" className="flex flex-col gap-3">
        <h2 id="audit-event-changes" className="text-lg font-semibold">
          Cambios
        </h2>
        <p className="text-sm text-muted-foreground">La bitácora registra qué campos cambiaron, nunca sus valores.</p>
        <DataTable
          caption="Campos cambiados"
          captionHidden
          columns={CHANGE_COLUMNS}
          // Un campo puede repetirse (p. ej. permisos añadidos y quitados): la posición distingue las filas.
          rows={event.changes.map((change, index) => ({ ...change, key: String(index) }))}
          getRowId={({ key }) => key}
          emptyTitle="Sin cambios de campos"
          emptyDescription="Este evento no registra campos cambiados."
        />
      </section>
    </>
  );
}

function EventDetail({ eventId, focusTarget }: { eventId: string; focusTarget: RefObject<HTMLElement | null> }) {
  const { event, error, isPending, isFetching, isForbidden, isNotFound, refetch } = useAuditLogEvent(eventId);

  if (isPending) {
    return <LoadingState label="Cargando el evento…" />;
  }
  if (isForbidden) {
    return <AccessDeniedState description={AUDIT_DENIED} />;
  }
  if (isNotFound) {
    // El mismo texto para un id inexistente, de otro tenant o fuera de alcance (§11.5).
    return <ErrorState title="No encontrado" description="No encontramos el evento que buscas." requestId={error?.requestId} />;
  }
  return (
    <>
      {error && !isFetching ? (
        <ErrorState
          {...auditErrorTexts(error, event ? 'No pudimos actualizar el evento' : 'No pudimos cargar el evento')}
          onRetry={() => {
            // El botón desaparece al reintentar: sin esto el foco caería en `<body>`.
            focusTarget.current?.focus();
            void refetch({ cancelRefetch: false });
          }}
        />
      ) : null}
      {error && isFetching ? <LoadingState label="Actualizando el evento…" /> : null}
      {event ? <EventFields event={event} /> : null}
    </>
  );
}

/** Detalle de un evento (FE-12-001): los campos de §13.1 y qué cambió, sin valores. */
export function AuditEventPage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const eventId = useParams<'eventId'>().eventId!;
  const { search } = useAuditFilters();
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          Detalle del evento
        </h1>
        <Button asChild variant="outline">
          <Link to={{ pathname: '..', search }}>
            <ArrowLeft aria-hidden="true" />
            Volver a auditoría
          </Link>
        </Button>
      </header>
      <AuditReadGate focusTarget={headingRef}>
        <EventDetail key={eventId} eventId={eventId} focusTarget={headingRef} />
      </AuditReadGate>
    </div>
  );
}
