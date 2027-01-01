import { Link } from 'react-router';
import { Button } from '@/shared/ui/components/button';
import { auditSearch, type AuditFilterValues } from '../hooks/audit-filters';

const SECTIONS = [
  { resourceType: 'role', label: 'Roles' },
  { resourceType: 'role-assignment', label: 'Asignaciones de rol' },
] as const;

/**
 * Historial de roles (FE-12-002): alterna entre los cambios de roles y los de sus asignaciones, que §13.2 no permite pedir juntos.
 * Solo aparece con uno de esos dos tipos de recurso. Conserva el actor, el resultado y las fechas; quita el recurso y la acción,
 * que son de un solo tipo.
 */
export function RoleHistoryNav({ filters }: { filters: AuditFilterValues }) {
  if (!SECTIONS.some(({ resourceType }) => resourceType === filters.resourceType)) {
    return null;
  }
  const { actorId, outcome, from, to } = filters;
  return (
    <nav aria-label="Historial de roles" className="flex flex-wrap gap-2">
      {SECTIONS.map(({ resourceType, label }) => {
        const isCurrent = resourceType === filters.resourceType;
        return (
          <Button key={resourceType} asChild variant={isCurrent ? 'secondary' : 'outline'}>
            <Link to={{ search: auditSearch({ actorId, resourceType, outcome, from, to }) }} aria-current={isCurrent ? 'true' : undefined}>
              {label}
            </Link>
          </Button>
        );
      })}
    </nav>
  );
}
