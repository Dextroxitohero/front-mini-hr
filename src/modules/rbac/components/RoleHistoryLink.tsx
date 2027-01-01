import type { ReactNode } from 'react';
import { History } from 'lucide-react';
import { Link } from 'react-router';
import { Can, usePermissionScope } from '@/shared/auth';
import { Button } from '@/shared/ui/components/button';
import { useRbacPermissionKeys } from '../hooks/useRbacPermissionKeys';
import { roleHistoryPath } from '../pages/paths';

export interface RoleHistoryLinkProps {
  /** Sin él, el historial de todos los roles del ámbito. */
  roleId?: string;
  children: ReactNode;
}

/** Enlace al historial de roles en el visor de auditoría (FE-12-002). Solo aparece con el permiso de lectura de auditoría del ámbito. */
export function RoleHistoryLink({ roleId, children }: RoleHistoryLinkProps) {
  const scope = usePermissionScope();
  return (
    <Can permission={useRbacPermissionKeys().auditRead}>
      <Button asChild variant="outline">
        <Link to={roleHistoryPath(scope === 'platform' ? 'platform' : 'tenant', roleId)}>
          <History aria-hidden="true" />
          {children}
        </Link>
      </Button>
    </Can>
  );
}
