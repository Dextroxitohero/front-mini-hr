import { useRef, useState, type RefObject } from 'react';
import { Download } from 'lucide-react';
import type { ApiError } from '@/shared/api';
import { toApiError } from '@/shared/api/query';
import { Can } from '@/shared/auth';
import { Button } from '@/shared/ui/components/button';
import { ConfirmDialog } from '@/shared/ui/confirm';
import { AccessDeniedState, ErrorState } from '@/shared/ui/states';
import { notify } from '@/shared/ui/toast';
import { AUDIT_PERMISSIONS, type AuditEventFilters } from '../api/types';
import { isForbiddenError } from '../hooks/audit-cache';
import { useAuditExport } from '../hooks/useAuditExport';
import { auditErrorTexts } from './labels';

function tooLargeDescription({ details }: ApiError): string {
  const limit = details.map((detail) => detail.limit).find((value) => Number.isSafeInteger(value) && Number(value) > 0);
  const exceeded = limit === undefined ? 'Supera el máximo de eventos' : `Supera el máximo de ${Number(limit).toLocaleString('es-MX')} eventos`;
  return `${exceeded} por archivo. Acota los filtros, por ejemplo con un periodo más corto, y vuelve a exportar.`;
}

function ExportErrorState({ error }: { error: ApiError }) {
  if (isForbiddenError(error)) {
    return <AccessDeniedState description="No tienes permiso para exportar la auditoría." />;
  }
  if (error.code === 'AUDIT_EXPORT_TOO_LARGE') {
    return <ErrorState title="La exportación es demasiado grande" description={tooLargeDescription(error)} requestId={error.requestId} />;
  }
  return <ErrorState {...auditErrorTexts(error, 'No pudimos exportar la auditoría')} />;
}

function filtersText(count: number): string {
  if (count === 0) {
    return 'No hay filtros aplicados.';
  }
  return count === 1 ? 'Se aplica 1 filtro.' : `Se aplican ${count} filtros.`;
}

export interface AuditExportProps {
  /** Filtros aplicados, como parámetros de §13.2. */
  params: AuditEventFilters;
  /** Cuántos filtros hay aplicados. «Desde» y «Hasta» cuentan por separado. */
  filterCount: number;
  /** Periodo que abarca, tal como lo muestra la página. */
  periodText: string;
  /** Query string de los filtros: al cambiar, el error de una exportación ya terminada deja de mostrarse. */
  search: string;
}

interface ExportActionProps extends Omit<AuditExportProps, 'search'> {
  /** `null` al empezar otra exportación. */
  onError: (error: ApiError | null) => void;
  errorRef: RefObject<HTMLElement | null>;
}

function ExportAction({ params, filterCount, periodText, onError, errorRef }: ExportActionProps) {
  const exportAudit = useAuditExport();

  const confirm = async () => {
    onError(null);
    try {
      const fileName = await exportAudit(params);
      if (fileName !== null) {
        notify.success('Auditoría exportada', `Se descargó ${fileName}.`);
      }
    } catch (raw) {
      onError(toApiError(raw));
    }
  };

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="self-start">
          <Download aria-hidden="true" />
          Exportar CSV
        </Button>
      }
      title="¿Exportar la auditoría?"
      description={`Esta exportación quedará registrada en la auditoría. ${filtersText(filterCount)} ${periodText}`}
      confirmLabel="Exportar"
      onConfirm={confirm}
      // Con un error el foco va a su mensaje; si no, Radix lo devuelve al botón.
      returnFocus={() => errorRef.current}
    />
  );
}

/**
 * «Exportar CSV» (FE-12-005). Solo existe con `audit:export` (tenant) o `platform-audit:export` (plataforma) confirmado, y dentro de
 * `AuditReadGate`. Es control de UX: el backend autoriza cada petición. Un `403` aquí no quita la lista: leer es otro permiso.
 *
 * El error vive fuera de `Can`: tras un `403` se recargan los permisos y el botón puede desaparecer, pero el mensaje no.
 */
export function AuditExport({ search, ...props }: AuditExportProps) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [lastSearch, setLastSearch] = useState(search);
  // Solo quita un error ya mostrado: el de un envío en curso llega después y se ve aunque entretanto cambiaran los filtros.
  if (search !== lastSearch) {
    setLastSearch(search);
    setError(null);
  }
  return (
    <>
      <Can permission={[AUDIT_PERMISSIONS.export, AUDIT_PERMISSIONS.platformExport]} mode="any">
        <ExportAction {...props} onError={setError} errorRef={errorRef} />
      </Can>
      {error ? (
        <div ref={errorRef} role="group" aria-label="Error de la exportación" tabIndex={-1} className="outline-none">
          <ExportErrorState error={error} />
        </div>
      ) : null}
    </>
  );
}
