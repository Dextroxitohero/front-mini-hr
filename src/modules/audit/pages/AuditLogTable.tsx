import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router';
import { useSessionTimeZone } from '@/modules/rbac';
import { toApiError } from '@/shared/api/query';
import { LocalDateTime, formatInstant, type IanaTimeZone } from '@/shared/datetime';
import { Button } from '@/shared/ui/components/button';
import { DataTable, type DataTableColumn } from '@/shared/ui/data-table';
import { AccessDeniedState, ErrorState, LoadingState } from '@/shared/ui/states';
import type { AuditEvent, AuditEventFilters } from '../api/types';
import { AuditActor, AuditOutcome, AuditResource, Code, CopyableRequestId } from '../components/EventValues';
import { AUDIT_DENIED, actionLabel, auditErrorTexts, knownActionLabel } from '../components/labels';
import { useAuditLog } from '../hooks/useAuditLog';

function auditColumns(timeZone: IanaTimeZone, search: string): readonly DataTableColumn<AuditEvent>[] {
  return [
    {
      id: 'occurredAt',
      header: 'Fecha',
      className: 'whitespace-nowrap',
      cell: ({ occurredAt }) => <LocalDateTime instant={occurredAt} timeZone={timeZone} timeStyle="medium" />,
    },
    { id: 'actor', header: 'Actor', cell: ({ actor }) => <AuditActor actor={actor} /> },
    {
      id: 'action',
      header: 'Acción',
      cell: ({ id, action, occurredAt }) => (
        <div className="flex flex-col gap-0.5">
          <Link
            // Relativa a la ruta del módulo, igual en `/app` y en `/admin`. El id es opaco: se codifica.
            to={{ pathname: encodeURIComponent(id), search }}
            // Distingue las filas de la misma acción en la lista de enlaces de un lector de pantalla.
            aria-label={`${actionLabel(action)}, ver detalle del ${formatInstant(occurredAt, timeZone, { timeStyle: 'medium' })}`}
            className="font-medium underline underline-offset-4"
          >
            {actionLabel(action)}
          </Link>
          {knownActionLabel(action) ? <Code value={action} /> : null}
        </div>
      ),
    },
    {
      id: 'resource',
      header: 'Recurso',
      cell: ({ resourceType, resourceId }) => <AuditResource resourceType={resourceType} resourceId={resourceId} />,
    },
    { id: 'outcome', header: 'Resultado', cell: ({ outcome, reason }) => <AuditOutcome outcome={outcome} reason={reason} /> },
    { id: 'requestId', header: 'Folio (requestId)', cell: ({ requestId }) => <CopyableRequestId requestId={requestId} /> },
  ];
}

/** Una petición ya en curso se reutiliza: un segundo clic no lanza otra. */
const REUSE_IN_FLIGHT = { cancelRefetch: false } as const;

/** Resultado de «Cargar más»: a qué fila llevar el foco (`null`: al contenedor). */
interface LoadMoreOutcome {
  focusRow: number | null;
}

function loadedMessage(added: number, total: number): string {
  if (added === 0) {
    return 'No hay eventos nuevos en esta página.';
  }
  return `${added === 1 ? '1 evento nuevo' : `${added} eventos nuevos`}. ${total} en total.`;
}

function emptyTexts(isFiltered: boolean, hasNextPage: boolean) {
  const title = isFiltered ? 'Ningún evento coincide con los filtros' : 'No hay eventos en los últimos 30 días';
  if (hasNextPage) {
    return { title, description: 'No hay eventos que mostrar en esta parte de la bitácora. Carga más para seguir buscando.' };
  }
  return {
    title,
    description: isFiltered ? 'Cambia o limpia los filtros para ver otros eventos.' : 'Elige otro periodo para ver eventos anteriores.',
  };
}

export interface AuditLogTableProps {
  params: AuditEventFilters;
  /** Query string de los filtros, para volver del detalle sin perderlos. */
  search: string;
}

/**
 * Tabla de la bitácora, con el patrón de `notifications/pages/NotificationMessagesTable`. Pide la lista al montarse, así que solo
 * debe montarse dentro de `AuditReadGate`. Con otros filtros u otro periodo es otra lista: el anuncio y el foco de «Cargar más»
 * empiezan de cero, pero el contenedor se conserva para no perder el foco.
 */
export function AuditLogTable({ params, search }: AuditLogTableProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // El mismo contenedor en todos los estados: al reintentar conserva el foco sea cual sea el resultado.
  return (
    <div ref={containerRef} role="group" aria-label="Eventos" tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {/* Sin «Hasta», el fin del periodo avanza a medianoche, y uno que así pase de 366 días deja de aplicarse (cambia `search`). */}
      <AuditLogResults key={`${search} ${params.to}`} params={params} search={search} containerRef={containerRef} />
    </div>
  );
}

/** Si el foco está dentro del contenedor, lo pasa a él: si no, caería en `<body>` al desaparecer el elemento. */
function keepFocusIn({ current: container }: RefObject<HTMLDivElement | null>) {
  if (container?.contains(document.activeElement)) {
    container.focus({ preventScroll: true });
  }
}

function AuditLogResults({ params, search, containerRef }: AuditLogTableProps & { containerRef: RefObject<HTMLDivElement | null> }) {
  const {
    events,
    countEvents,
    data,
    isPending,
    isForbidden,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useAuditLog(params);
  const timeZone = useSessionTimeZone();
  const columns = useMemo(() => auditColumns(timeZone, search), [timeZone, search]);
  const [outcome, setOutcome] = useState<LoadMoreOutcome | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const loadedPages = data?.pages.length ?? 0;

  // El recuento anunciado deja de valer en cuanto se recarga la lista o se retira el acceso.
  if (announcement && (!data || (isFetching && !isFetchingNextPage))) {
    setAnnouncement('');
  }

  // Al cambiar los filtros, o a medianoche, se sustituye la lista. Al limpiar un efecto de layout, lo que se va a quitar sigue en el documento.
  useLayoutEffect(() => () => keepFocusIn(containerRef), [containerRef]);

  useEffect(() => {
    const container = containerRef.current;
    const active = document.activeElement;
    // Si mientras cargaba el usuario llevó el foco a otra parte de la página, se queda donde está.
    if (!outcome || !container || (active && active !== document.body && !container.contains(active))) {
      return;
    }
    const row = outcome.focusRow === null ? undefined : container.querySelectorAll<HTMLElement>('tbody tr')[outcome.focusRow];
    if (row) {
      row.tabIndex = -1;
    }
    (row ?? container).focus();
  }, [outcome, containerRef]);

  const apiError = error ? toApiError(error) : null;

  // Las páginas ya cargadas se borran de la caché en `useAuditLog`.
  if (isForbidden) {
    return <AccessDeniedState description={AUDIT_DENIED} />;
  }

  const loadMore = async () => {
    setOutcome(null);
    setAnnouncement('');
    const result = await fetchNextPage(REUSE_IN_FLIGHT);
    if (result.isError) {
      // El error se anuncia solo (`role="alert"`); el botón ya no está.
      setOutcome({ focusRow: null });
    } else if (result.data && result.data.pages.length > loadedPages) {
      const total = countEvents(result.data);
      const added = total - events.length;
      setOutcome({ focusRow: added > 0 ? events.length : null });
      setAnnouncement(loadedMessage(added, total));
    }
  };

  const retry = (request: () => Promise<unknown>) => () => {
    // El botón desaparece al reintentar: sin esto el foco caería en `<body>`.
    containerRef.current?.focus();
    void request();
  };
  const retryList = retry(() => refetch(REUSE_IN_FLIGHT));

  if (!data && apiError && !isPending) {
    return isFetching ? (
      <LoadingState label="Cargando eventos de auditoría…" />
    ) : (
      <ErrorState {...auditErrorTexts(apiError, 'No pudimos cargar la auditoría')} onRetry={retryList} />
    );
  }

  const empty = emptyTexts(search !== '', hasNextPage);

  return (
    <>
      <p className="text-sm text-muted-foreground">Fechas en la zona horaria {timeZone}.</p>
      {/* Sin página siguiente de por medio, un error con datos es una recarga fallida: lo mostrado puede estar desactualizado. */}
      {apiError && !isFetchNextPageError ? (
        isFetching ? (
          <LoadingState label="Actualizando la auditoría…" />
        ) : (
          <ErrorState {...auditErrorTexts(apiError, 'No pudimos actualizar la auditoría')} onRetry={retryList} />
        )
      ) : null}
      <DataTable
        caption="Eventos de auditoría"
        captionHidden
        columns={columns}
        rows={events}
        getRowId={(event) => event.id}
        isLoading={isPending}
        emptyTitle={empty.title}
        emptyDescription={empty.description}
      />
      {apiError && isFetchNextPageError ? (
        isFetchingNextPage ? (
          <LoadingState label="Cargando más eventos…" />
        ) : (
          <ErrorState {...auditErrorTexts(apiError, 'No pudimos cargar más eventos')} onRetry={retry(loadMore)} />
        )
      ) : null}
      {hasNextPage && !isFetchNextPageError ? (
        <div className="flex justify-center">
          {/* `fetchNextPage` cancelaría una recarga en curso: se espera a que termine. */}
          <Button type="button" variant="outline" onClick={() => void loadMore()} disabled={isFetching}>
            {isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      ) : null}
      {/* Siempre montada: una región viva creada ya con texto puede no anunciarse. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
