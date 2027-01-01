// No desde el índice de `audit`: ese módulo depende de este y el ciclo pasaría por sus páginas.
import { PLATFORM_AUDIT_PATH, TENANT_AUDIT_PATH } from '@/modules/audit/pages/paths';

/**
 * Visor de auditoría (12-audit) con el historial de los roles del ámbito, o el de uno solo. El visor enlaza desde ahí con el de las
 * asignaciones: §13.2 admite un único `resourceType` por consulta.
 */
export function roleHistoryPath(scope: 'platform' | 'tenant', roleId?: string): string {
  const search = new URLSearchParams({ resourceType: 'role', ...(roleId !== undefined && { resourceId: roleId }) });
  return `${scope === 'platform' ? PLATFORM_AUDIT_PATH : TENANT_AUDIT_PATH}?${search.toString()}`;
}
