import type { ReactNode } from 'react';
import { RbacApiProvider } from '@/modules/rbac';
import type { AccessRequirement } from '@/shared/auth';
import { RequireAccess } from './RequireAccess';

export interface ProtectedAreaProps extends AccessRequirement {
  /** Layout del ámbito. */
  children: ReactNode;
}

/**
 * Elemento raíz de cada ámbito protegido: guard → adaptador RBAC → layout. Es el **único** sitio donde la app monta
 * `RbacApiProvider` (FE-05-008), así que el menú y las páginas comparten adaptador y consulta de permisos efectivos.
 *
 * Va dentro de `RequireAccess`, y no en `AppProviders`, para no crear el adaptador ni pedir permisos sin sesión o en un
 * ámbito ajeno. También cubre `/me`: `GET /permissions/effective` solo exige sesión (§11.2), y en ámbito `self` responde
 * sin permisos, no con un `403`. Aunque fallara, el portal seguiría funcionando: ninguna de sus entradas ni páginas los usa.
 */
export function ProtectedArea({ children, ...requirement }: ProtectedAreaProps) {
  return (
    <RequireAccess {...requirement}>
      <RbacApiProvider>{children}</RbacApiProvider>
    </RequireAccess>
  );
}
