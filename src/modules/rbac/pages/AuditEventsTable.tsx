import { useMemo, useRef, type ReactNode } from 'react';
import { toApiError } from '@/shared/api/query';
import { LocalDateTime, type IanaTimeZone } from '@/shared/datetime';
import { Button } from '@/shared/ui/components/button';
import { DataTable, type DataTableColumn } from '@/shared/ui/data-table';
import { AccessDeniedState, ErrorState } from '@/shared/ui/states';
import type { AuditEvent } from '../api/types';
import { auditActionLabel, auditResourceTypeLabel } from '../components/labels';
import { useAuditEvents } from '../hooks/useAuditEvents';
import { useSessionTimeZone } from '../hooks/useSessionTimeZone';

/** Id opaco, sin resolver a un nombre: no hay endpoint para ello. */
function OpaqueValue({ value }: { value: string }) {
  return <code className="font-mono text-xs break-all">{value}</code>;
}

function auditColumns(timeZone: IanaTimeZone): readonly DataTableColumn<AuditEvent>[] {
  return [
    {
      id: 'occurredAt',
      header: 'Fecha',
      className: 'whitespace-nowrap',
      cell: (event) => <LocalDateTime instant={event.occurredAt} timeZone={timeZone} timeStyle="medium" fallback="Fecha no disponible" />,
    },
    { id: 'actor', header: 'Actor', cell: (event) => <OpaqueValue value={event.actorId} /> },
    { id: 'action', header: 'Acción', cell: (event) => auditActionLabel(event.action) },
    {
      id: 'resource',
      header: 'Recurso',
      cell: (event) => (
        <>
          {auditResourceTypeLabel(event.resourceType)} <OpaqueValue value={event.resourceId} />
        </>
      ),
    },
    { id: 'requestId', header: 'Folio (requestId)', cell: (event) => <OpaqueValue value={event.requestId} /> },
  ];
}

/** 12-audit aún no existe: el Gateway puede no conocer la ruta (`404`) o no implementarla (`501`). */
const UNAVAILABLE_STATUS: readonly number[] = [404, 501];

export interface AuditEventsTableProps {
  /** Tenant de la sesión: no se pinta ningún evento de otro. */
  tenantId: string;
}

/**
 * Tabla de auditoría de roles, permisos y asignaciones (FE-05-006). Pide la lista al montarse, así que solo debe montarse
 * con `audit:read` confirmado; el backend vuelve a autorizar.
 */
export function AuditEventsTable({ tenantId }: AuditEventsTableProps) {
  const { events, data, isPending, error, refetch, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError } =
    useAuditEvents(tenantId);
  const timeZone = useSessionTimeZone();
  const columns = useMemo(() => auditColumns(timeZone), [timeZone]);
  const containerRef = useRef<HTMLDivElement>(null);
  const apiError = error ? toApiError(error) : null;

  // El mismo contenedor en todos los estados: al reintentar conserva el foco sea cual sea el resultado.
  const inContainer = (content: ReactNode) => (
    <div ref={containerRef} role="group" aria-label="Eventos de auditoría" tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {content}
    </div>
  );

  // También con páginas ya cargadas: el backend acaba de decir que no se pueden ver.
  if (apiError?.code === 'FORBIDDEN') {
    return inContainer(<AccessDeniedState description="No tienes permiso para ver la auditoría." />);
  }
  if (apiError && !data && UNAVAILABLE_STATUS.includes(apiError.status)) {
    return inContainer(
      <ErrorState
        title="Auditoría no disponible"
        description="El registro de cambios de roles todavía no está habilitado en este entorno."
        requestId={apiError.requestId}
      />,
    );
  }

  const retry = (request: () => Promise<unknown>) => () => {
    // El botón desaparece al reintentar: sin esto el foco caería en `<body>`.
    containerRef.current?.focus();
    void request();
  };

  return inContainer(
    <>
      <p className="text-sm text-muted-foreground">Fechas en la zona horaria {timeZone}.</p>
      {/* Sin página siguiente de por medio, un error con datos es una recarga fallida: lo mostrado puede estar desactualizado. */}
      {data && apiError && !isFetchNextPageError ? (
        <ErrorState
          title="No pudimos actualizar la auditoría"
          description={apiError.message}
          requestId={apiError.requestId}
          onRetry={retry(refetch)}
        />
      ) : null}
      <DataTable
        caption="Cambios de roles, permisos y asignaciones"
        captionHidden
        columns={columns}
        rows={events}
        getRowId={(event) => event.id}
        isLoading={isPending}
        error={!data && apiError ? { message: apiError.message, requestId: apiError.requestId } : null}
        onRetry={retry(refetch)}
        emptyTitle="No hay cambios registrados"
        emptyDescription={
          hasNextPage
            ? 'No hay eventos que mostrar en esta parte del registro. Carga más para seguir buscando.'
            : 'Cuando cambien los roles, sus permisos o sus asignaciones aparecerán aquí.'
        }
      />
      {isFetchNextPageError && apiError ? (
        <ErrorState
          title="No pudimos cargar más eventos"
          description={apiError.message}
          requestId={apiError.requestId}
          onRetry={retry(fetchNextPage)}
        />
      ) : null}
      {hasNextPage && !isFetchNextPageError ? (
        <div className="flex justify-center">
          {/* `fetchNextPage` cancelaría una recarga en curso: se espera a que termine. */}
          <Button type="button" variant="outline" onClick={() => void fetchNextPage()} disabled={isFetching}>
            {isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      ) : null}
    </>,
  );
}
