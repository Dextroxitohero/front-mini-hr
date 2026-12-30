import { RbacApiProvider } from '../context/RbacApiProvider';
import { RolesAuditPage } from './RolesAuditPage';

/** Entrada de ruta: auditoría de roles con el adaptador de datos por defecto (mock hasta 12-audit). */
export function RolesAuditRoute() {
  return (
    <RbacApiProvider>
      <RolesAuditPage />
    </RbacApiProvider>
  );
}
