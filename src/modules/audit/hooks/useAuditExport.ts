import { useEffect, useRef } from 'react';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { effectivePermissionsKey, useSessionIdentity, useSessionTimeZone } from '@/modules/rbac';
import { isUnauthenticatedError, toApiError } from '@/shared/api/query';
import { auditLogKeys } from '../api/query-keys';
import type { AuditEventFilters } from '../api/types';
import { useAuditApi } from '../context/audit-api-context';
import { failEvents, isForbiddenError } from './audit-cache';
import { todayIn } from './useToday';

/** §13.2: el CSV lleva BOM, sin el que Excel no lee bien los acentos. `response.text()` lo quita, así que aquí se repone. */
const BOM = '\uFEFF';

/** Descarga local por `Blob`: no navega ni abre ventanas. */
function downloadCsv(csv: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([csv.startsWith(BOM) ? csv : `${BOM}${csv}`], { type: 'text/csv;charset=utf-8' }));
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
 * Recarga las listas. Recargar cancela lo que esté en curso, así que antes espera a las páginas de «Cargar más»: si no, se perderían sin
 * aviso. Una carga o recarga en curso no se espera: pudo pedirse antes de la exportación, y la nueva la sustituye.
 */
async function reloadLists(queryClient: QueryClient): Promise<void> {
  const loadingMore = queryClient.getQueryCache().findAll({
    queryKey: auditLogKeys.lists(),
    predicate: ({ state }) => state.fetchStatus !== 'idle' && Boolean(state.fetchMeta?.fetchMore),
  });
  // También si la página falla o se cancela.
  await Promise.allSettled(loadingMore.map((query) => query.promise));
  await queryClient.invalidateQueries({ queryKey: auditLogKeys.lists() });
}

/**
 * Exporta la bitácora (`GET /audit-events/export`, §13.2) y descarga el CSV. Devuelve el nombre del archivo, o `null` si la vista se
 * desmontó antes (otra sesión, permiso perdido): entonces no se descarga nada. El CSV no entra en la caché.
 *
 * Es una mutación aunque sea un `GET`: cada llamada queda registrada, así que no se reintenta ni se revalida sola. Mientras haya una
 * en curso, otra llamada devuelve la misma.
 *
 * - Al terminar, recarga las listas, que ya incluyen su `audit-export.create`, sin cortar un «Cargar más» en curso. Si falla, no.
 * - `401`: borra los eventos cargados, igual que `useAuditLog`.
 * - `403`: vuelve a pedir los permisos efectivos, que estaban desactualizados. La lista se queda: leer es otro permiso.
 */
export function useAuditExport(): (filters: AuditEventFilters) => Promise<string | null> {
  const api = useAuditApi();
  const timeZone = useSessionTimeZone();
  const identity = useSessionIdentity();
  const queryClient = useQueryClient();
  const controller = useRef<AbortController | null>(null);
  const inFlight = useRef<Promise<string | null> | null>(null);
  const { mutateAsync } = useMutation({
    // La vista muestra el error con su folio.
    meta: { errorToast: false },
    // Sin conexión falla en el acto: en pausa, el diálogo no se podría cerrar y se enviaría sola al volver la red.
    networkMode: 'always',
    mutationFn: async ({ filters, signal }: { filters: AuditEventFilters; signal: AbortSignal }) => {
      let csv: string;
      try {
        csv = await api.exportEvents(filters, { signal });
      } catch (error) {
        if (signal.aborted) {
          return null;
        }
        throw error;
      }
      if (signal.aborted) {
        return null;
      }
      const fileName = `auditoria-${todayIn(timeZone)}.csv`;
      downloadCsv(csv, fileName);
      return fileName;
    },
    onSuccess: (fileName) => {
      if (fileName !== null) {
        // Sin esperarla: el diálogo se cierra en cuanto se descarga el archivo.
        void reloadLists(queryClient);
      }
    },
    onError: async (raw) => {
      const error = toApiError(raw);
      if (isUnauthenticatedError(error)) {
        await failEvents(queryClient, identity, error);
      } else if (isForbiddenError(error)) {
        void queryClient.invalidateQueries({ queryKey: effectivePermissionsKey });
      }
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
