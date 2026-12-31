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
    default:
      return action;
  }
}

/**
 * Etiquetas de las acciones de auditoría de roles. Los nombres son **provisionales hasta 12-audit**, que fijará el catálogo
 * de eventos: si cambian, se actualizan aquí y en los fixtures.
 */
const AUDIT_ACTION_LABELS: ReadonlyMap<string, string> = /* @__PURE__ */ new Map([
  ['role.created', 'Rol creado'],
  ['role.updated', 'Rol editado'],
  ['role.deleted', 'Rol eliminado'],
  ['role.permissions.replaced', 'Permisos del rol reemplazados'],
  ['role-assignment.created', 'Rol asignado'],
  ['role-assignment.deleted', 'Asignación de rol revocada'],
]);

/** Etiqueta de una acción de auditoría; una desconocida se muestra tal cual. */
export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS.get(action) ?? action;
}

/** Etiqueta del tipo de recurso de un evento; uno desconocido se muestra tal cual. */
export function auditResourceTypeLabel(resourceType: string): string {
  return resourceType === 'role' ? 'Rol' : resourceType;
}

export const ROLE_SCOPE_LABELS: Readonly<Record<RoleScope, string>> = {
  platform: 'Plataforma',
  tenant: 'Tenant',
};
