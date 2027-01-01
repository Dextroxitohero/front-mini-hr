import type { RoleScope, RoleType } from '../api/types';

export const ROLE_TYPE_LABELS: Readonly<Record<RoleType, string>> = {
  system: 'Sistema',
  custom: 'Personalizado',
};

/** Acciones habituales (ADR-008); otras que declare un módulo se muestran con su clave. */
export function actionLabel(action: string): string {
  switch (action) {
    case 'read':
      return 'Ver';
    case 'create':
      return 'Crear';
    case 'update':
      return 'Editar';
    case 'delete':
      return 'Eliminar';
    case 'retry':
      return 'Reintentar';
    case 'export':
      return 'Exportar';
    default:
      return action;
  }
}

export const ROLE_SCOPE_LABELS: Readonly<Record<RoleScope, string>> = {
  platform: 'Plataforma',
  tenant: 'Tenant',
};
