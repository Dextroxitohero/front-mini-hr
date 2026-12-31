import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useSessionTimeZone } from '@/modules/rbac';
import { toApiError } from '@/shared/api/query';
import { LocalDateTime, formatInstant, type IanaTimeZone } from '@/shared/datetime';
import { Button } from '@/shared/ui/components/button';
import { DataTable, type DataTableColumn } from '@/shared/ui/data-table';
import { AccessDeniedState, ErrorState, LoadingState } from '@/shared/ui/states';
import type { NotificationMessage } from '../api/types';
import { RECIPIENT_UNAVAILABLE, channelLabel, eventTypeLabel } from '../components/labels';
import { NotificationStatus } from '../components/NotificationStatus';
import type { NotificationMessageFilters } from '../hooks/message-filters';
import { messagesOf, useNotificationMessages } from '../hooks/useNotificationMessages';
import { historySearch } from './history-filters';
import { notificationMessagePath } from './paths';

function messageColumns(timeZone: IanaTimeZone, search: string): readonly DataTableColumn<NotificationMessage>[] {
  return [
    {
      id: 'createdAt',
      header: 'Fecha',
      className: 'whitespace-nowrap',
      cell: ({ createdAt }) => <LocalDateTime instant={createdAt} timeZone={timeZone} timeStyle="medium" />,
    },
    {
      id: 'eventType',
      header: 'Tipo y plantilla',
      cell: ({ id, eventType, templateCode, templateVersion, createdAt }) => (
        <div className="flex flex-col gap-0.5">
          <Link
            to={`${notificationMessagePath(id)}${search}`}
            // Distingue las filas del mismo tipo en la lista de enlaces de un lector de pantalla.
            aria-label={`${eventTypeLabel(eventType)}, ver detalle del ${formatInstant(createdAt, timeZone, { timeStyle: 'medium' })}`}
            className="font-medium underline underline-offset-4"
          >
            {eventTypeLabel(eventType)}
          </Link>
          <span className="text-xs text-muted-foreground">
            Plantilla {templateCode} · v{templateVersion}
          </span>
        </div>
      ),
    },
    { id: 'channel', header: 'Canal', cell: ({ channel }) => channelLabel(channel) },
    { id: 'recipient', header: 'Destinatario', cell: ({ recipient }) => recipient ?? RECIPIENT_UNAVAILABLE },
    {
      id: 'status',
      header: 'Estado',
      cell: ({ status, retryable }) => <NotificationStatus status={status} retryable={retryable} />,
    },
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
    return 'No hay mensajes nuevos en esta página.';
  }
  return `${added === 1 ? '1 mensaje nuevo' : `${added} mensajes nuevos`}. ${total} en total.`;
}

function emptyTexts(isFiltered: boolean, hasNextPage: boolean) {
  const title = isFiltered ? 'Ningún mensaje coincide con los filtros' : 'No hay mensajes';
  if (hasNextPage) {
    return { title, description: 'No hay mensajes que mostrar en esta parte del historial. Carga más para seguir buscando.' };
  }
  return {
    title,
    description: isFiltered
      ? 'Cambia o limpia los filtros para ver otros mensajes.'
      : 'Cuando el sistema envíe mensajes a las personas de tu empresa aparecerán aquí.',
  };
}

export interface NotificationMessagesTableProps {
  filters: NotificationMessageFilters;
}

/**
 * Tabla del historial (FE-07-003), con el patrón de `rbac/pages/AuditEventsTable`. Pide la lista al montarse, así que solo debe
 * montarse dentro de `NotificationsReadGate`; el backend vuelve a autorizar. Móntala con una `key` por filtros: el anuncio y el
 * foco de «Cargar más» son de una lista concreta.
 */
export function NotificationMessagesTable({ filters }: NotificationMessagesTableProps) {
  const {
    messages,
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
  } = useNotificationMessages(filters);
  const timeZone = useSessionTimeZone();
  const search = historySearch(filters);
  const columns = useMemo(() => messageColumns(timeZone, search), [timeZone, search]);
  const containerRef = useRef<HTMLDivElement>(null);
  const [outcome, setOutcome] = useState<LoadMoreOutcome | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const loadedPages = data?.pages.length ?? 0;

  // El recuento anunciado deja de valer en cuanto se recarga la lista o se retira el acceso.
  if (announcement && (!data || (isFetching && !isFetchingNextPage))) {
    setAnnouncement('');
  }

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
  }, [outcome]);

  const apiError = error ? toApiError(error) : null;

  // El mismo contenedor en todos los estados: al reintentar conserva el foco sea cual sea el resultado.
  const inContainer = (content: ReactNode) => (
    <div ref={containerRef} role="group" aria-label="Mensajes" tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {content}
    </div>
  );

  // Las páginas ya cargadas se borran de la caché en `useNotificationMessages`.
  if (isForbidden) {
    return inContainer(<AccessDeniedState description="No tienes permiso para ver las notificaciones." />);
  }

  const loadMore = async () => {
    setOutcome(null);
    setAnnouncement('');
    const result = await fetchNextPage(REUSE_IN_FLIGHT);
    if (result.isError) {
      // El error se anuncia solo (`role="alert"`); el botón ya no está.
      setOutcome({ focusRow: null });
    } else if (result.data && result.data.pages.length > loadedPages) {
      const total = messagesOf(result.data, filters).length;
      const added = total - messages.length;
      setOutcome({ focusRow: added > 0 ? messages.length : null });
      setAnnouncement(loadedMessage(added, total));
    }
  };

  const retry = (request: () => Promise<unknown>) => () => {
    // El botón desaparece al reintentar: sin esto el foco caería en `<body>`.
    containerRef.current?.focus();
    void request();
  };
  const retryList = retry(() => refetch(REUSE_IN_FLIGHT));
  const empty = emptyTexts(search !== '', hasNextPage);

  return inContainer(
    <>
      <p className="text-sm text-muted-foreground">Fechas en la zona horaria {timeZone}.</p>
      {/* Sin página siguiente de por medio, un error con datos es una recarga fallida: lo mostrado puede estar desactualizado. */}
      {data && apiError && !isFetchNextPageError ? (
        isFetching ? (
          <LoadingState label="Actualizando el historial…" />
        ) : (
          <ErrorState
            title="No pudimos actualizar el historial"
            description={apiError.message}
            requestId={apiError.requestId}
            onRetry={retryList}
          />
        )
      ) : null}
      <DataTable
        caption="Historial de mensajes"
        captionHidden
        columns={columns}
        rows={messages}
        getRowId={(message) => message.id}
        isLoading={isPending}
        error={!data && apiError ? { message: apiError.message, requestId: apiError.requestId } : null}
        onRetry={retryList}
        emptyTitle={empty.title}
        emptyDescription={empty.description}
      />
      {data && isFetchNextPageError && apiError ? (
        isFetchingNextPage ? (
          <LoadingState label="Cargando más mensajes…" />
        ) : (
          <ErrorState
            title="No pudimos cargar más mensajes"
            description={apiError.message}
            requestId={apiError.requestId}
            onRetry={retry(loadMore)}
          />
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
    </>,
  );
}
