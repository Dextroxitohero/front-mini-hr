import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useSessionTimeZone } from '@/modules/rbac';
import { auditSearch, parseAuditFilters, readAuditSearch, type AuditFilterIssues, type AuditFilterValues } from './audit-filters';

/** Filtros de la bitácora. Viven en la URL: se pueden compartir y «Atrás» los deshace. */
export function useAuditFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const timeZone = useSessionTimeZone();
  // Un solo «hoy» por visita: el periodo, y con él la consulta, no cambia entre renders.
  const [now] = useState(() => new Date());
  const parsed = useMemo(() => parseAuditFilters(readAuditSearch(searchParams), timeZone, now), [searchParams, timeZone, now]);

  const apply = (draft: AuditFilterValues): AuditFilterIssues => {
    const { values, issues } = parseAuditFilters(draft, timeZone, now);
    const next = new URLSearchParams(auditSearch(values));
    if (Object.keys(issues).length === 0 && next.toString() !== searchParams.toString()) {
      setSearchParams(next);
    }
    return issues;
  };

  return { ...parsed, search: auditSearch(parsed.values), apply, clear: () => setSearchParams({}) };
}
