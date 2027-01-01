import { useEffect, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useSessionTimeZone } from '@/modules/rbac';
import type { AuditEventFilters } from '../api/types';
import { useAuditApi } from '../context/audit-api-context';
import { todayIn } from './useToday';

/** Descarga local por `Blob`: no navega ni abre ventanas. */
function downloadCsv(csv: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // En la tarea siguiente: algunos navegadores leen la URL después del clic.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/**
 * Exporta la bitácora (`GET /audit-events/export`, §13.2) y descarga el CSV. Devuelve el nombre del archivo, o `null` si la vista se
 * desmontó antes (otra sesión, permiso perdido): entonces no se descarga nada. El CSV no entra en la caché.
 *
 * Es una mutación aunque sea un `GET`: cada llamada queda registrada, así que no se reintenta ni se revalida sola. Mientras haya una
 * en curso, otra llamada devuelve la misma.
 */
export function useAuditExport(): (filters: AuditEventFilters) => Promise<string | null> {
  const api = useAuditApi();
  const timeZone = useSessionTimeZone();
  const controller = useRef<AbortController | null>(null);
  const inFlight = useRef<Promise<string | null> | null>(null);
  const { mutateAsync } = useMutation({
    // La vista muestra el error con su folio.
    meta: { errorToast: false },
    mutationFn: async ({ filters, signal }: { filters: AuditEventFilters; signal: AbortSignal }) => {
      const csv = await api.exportEvents(filters, { signal });
      if (signal.aborted) {
        return null;
      }
      const fileName = `auditoria-${todayIn(timeZone)}.csv`;
      downloadCsv(csv, fileName);
      return fileName;
    },
  });

  useEffect(() => () => controller.current?.abort(), []);

  return (filters) => {
    if (!inFlight.current) {
      controller.current = new AbortController();
      inFlight.current = mutateAsync({ filters, signal: controller.current.signal }).finally(() => {
        inFlight.current = null;
      });
    }
    return inFlight.current;
  };
}
