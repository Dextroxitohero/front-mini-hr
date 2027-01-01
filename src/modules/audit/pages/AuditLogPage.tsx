import { useRef } from 'react';
import { formatCivilDate } from '@/shared/datetime';
import { AuditExport } from '../components/AuditExport';
import { AuditFilters } from '../components/AuditFilters';
import { AuditReadGate } from '../components/AuditReadGate';
import { RoleHistoryNav } from '../components/RoleHistoryNav';
import { AUDIT_DEFAULT_RANGE_DAYS } from '../api/types';
import { AUDIT_FILTER_NAMES, FILTER_LABELS, type AuditFilterIssues } from '../hooks/audit-filters';
import { useAuditFilters } from '../hooks/useAuditFilters';
import { AuditLogTable } from './AuditLogTable';

/** Aviso de los filtros de la URL que no se aplican. No repite el valor recibido. */
function IgnoredFilters({ issues }: { issues: AuditFilterIssues }) {
  const ignored = AUDIT_FILTER_NAMES.filter((name) => issues[name]);
  if (ignored.length === 0) {
    return null;
  }
  return (
    <div role="status" className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
      <p className="font-medium">Ignoramos los filtros de la dirección que no son válidos:</p>
      <ul className="list-disc pl-5">
        {ignored.map((name) => (
          <li key={name}>
            {FILTER_LABELS[name]}: {issues[name]}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Visor de la bitácora de auditoría (FE-12-001), en tenant y en plataforma. No ofrece filtro por tenant (spec regla 6, DA-15): cada
 * sesión ve solo los eventos de su ámbito.
 */
export function AuditLogPage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { values, issues, params, period, search, apply, clear } = useAuditFilters();
  const periodText = period
    ? `Periodo: del ${formatCivilDate(period.firstDay)} al ${formatCivilDate(period.lastDay)}.`
    : `Periodo: últimos ${AUDIT_DEFAULT_RANGE_DAYS} días.`;
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          Auditoría
        </h1>
        <p className="text-sm text-muted-foreground">Quién hizo qué, sobre qué recurso y con qué resultado.</p>
      </header>
      <AuditReadGate focusTarget={headingRef}>
        <RoleHistoryNav filters={values} />
        <AuditFilters filters={values} hasIgnored={Object.keys(issues).length > 0} onApply={apply} onClear={clear} />
        <IgnoredFilters issues={issues} />
        <p className="text-sm text-muted-foreground">{periodText}</p>
        <AuditExport params={params} filterCount={Object.keys(values).length} periodText={periodText} search={search} />
        <AuditLogTable params={params} search={search} />
      </AuditReadGate>
    </div>
  );
}
