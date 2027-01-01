import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useSessionTimeZone } from '@/modules/rbac';
import { auditSearch, parseAuditFilters, readAuditSearch, type AuditFilterIssues, type AuditFilterValues } from './audit-filters';
import { todayIn, useToday } from './useToday';

/** Filtros de la bitácora. Viven en la URL: se pueden compartir y «Atrás» los deshace. */
export function useAuditFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const timeZone = useSessionTimeZone();
  // Una fecha y no un instante: el periodo, y con él la consulta, solo cambia al cambiar de día.
  const today = useToday(timeZone);
  const parsed = useMemo(() => parseAuditFilters(readAuditSearch(searchParams), timeZone, today), [searchParams, timeZone, today]);

  const apply = (draft: AuditFilterValues): AuditFilterIssues => {
    const { values, issues } = parseAuditFilters(draft, timeZone, todayIn(timeZone));
    const next = new URLSearchParams(auditSearch(values));
    if (Object.keys(issues).length === 0 && next.toString() !== searchParams.toString()) {
      setSearchParams(next);
    }
    return issues;
  };

  return { ...parsed, search: auditSearch(parsed.values), apply, clear: () => setSearchParams({}) };
}
