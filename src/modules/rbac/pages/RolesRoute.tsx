import { RbacApiProvider } from '../context/RbacApiProvider';
import { RolesPage } from './RolesPage';

/** Entrada de ruta: página de roles con el adaptador de datos por defecto (mock hasta BE-05). */
export function RolesRoute() {
  return (
    <RbacApiProvider>
      <RolesPage />
    </RbacApiProvider>
  );
}
