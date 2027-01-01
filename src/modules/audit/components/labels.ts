import type { ApiError } from '@/shared/api';
import type { AuditChangeKind } from '../api/types';

/**
 * Catálogo local de textos. `Map` y no un objeto: un código como `constructor` no debe encontrar nada. Las acciones se nombran con
 * un sustantivo porque también describen intentos denegados.
 */
const ACTION_LABELS: ReadonlyMap<string, string> = /* @__PURE__ */ new Map([
  ['role.create', 'Creación de rol'],
  ['role.update', 'Edición de rol'],
  ['role.delete', 'Eliminación de rol'],
  ['role.permissions.update', 'Cambio de permisos de rol'],
  ['role-assignment.create', 'Asignación de rol'],
  ['role-assignment.delete', 'Revocación de rol asignado'],
  ['notification-message.retry', 'Reintento de notificación'],
  ['notification-preference.update', 'Cambio de preferencias de notificación'],
  ['audit-export.create', 'Exportación de auditoría'],
]);

const RESOURCE_TYPE_LABELS: ReadonlyMap<string, string> = /* @__PURE__ */ new Map([
  ['role', 'Rol'],
  ['role-assignment', 'Asignación de rol'],
  ['notification-message', 'Notificación'],
  ['notification-preference', 'Preferencia de notificación'],
  ['audit-export', 'Exportación de auditoría'],
]);

const ACTOR_TYPE_LABELS: ReadonlyMap<string, string> = /* @__PURE__ */ new Map([
  ['user', 'Usuario'],
  ['platform', 'Plataforma'],
  ['system', 'Sistema'],
]);

const OUTCOME_LABELS: ReadonlyMap<string, string> = /* @__PURE__ */ new Map([
  ['succeeded', 'Realizado'],
  ['denied', 'Denegado'],
]);

export const CHANGE_LABELS: Readonly<Record<AuditChangeKind, string>> = {
  set: 'Asignado',
  unset: 'Vaciado',
  updated: 'Modificado',
  added: 'Añadido',
  removed: 'Quitado',
  unknown: 'Otro cambio',
};

/** `undefined` si la acción no está en el catálogo: entonces solo se muestra su código. */
export const knownActionLabel = (action: string): string | undefined => ACTION_LABELS.get(action);
/** Un código desconocido se muestra tal cual. */
export const actionLabel = (action: string): string => ACTION_LABELS.get(action) ?? action;
export const resourceTypeLabel = (resourceType: string): string => RESOURCE_TYPE_LABELS.get(resourceType) ?? resourceType;
export const actorTypeLabel = (actorType: string): string => ACTOR_TYPE_LABELS.get(actorType) ?? actorType;
export const outcomeLabel = (outcome: string): string => OUTCOME_LABELS.get(outcome) ?? outcome;

export const NO_VALUE = '—';
export const AUDIT_DENIED = 'No tienes permiso para ver la auditoría.';

/** Textos de `ErrorState`. El `503` es el estado normal mientras no haya persistencia (D-14) y tiene los suyos. */
export function auditErrorTexts(error: ApiError, title: string): { title: string; description: string; requestId: string } {
  const { requestId } = error;
  return error.status === 503
    ? {
        title: 'Servicio de auditoría no disponible',
        description: 'La bitácora no se puede consultar en este momento. Intenta de nuevo más tarde.',
        requestId,
      }
    : { title, description: error.message, requestId };
}
