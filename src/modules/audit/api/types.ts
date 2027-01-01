/** Tipos de 12-audit según `contracts/API.md` §13 (`propuesto`). */
import type { IsoInstant, OpaqueId, PaginationParams } from '@/shared/api';
import type { PermissionKey } from '@/shared/auth';

/** Permisos del módulo (§13.4): lectura y exportación, uno por ámbito. */
export const AUDIT_PERMISSIONS = {
  read: 'audit:read',
  platformRead: 'platform-audit:read',
  export: 'audit:export',
  platformExport: 'platform-audit:export',
} as const satisfies Record<string, PermissionKey>;

/** Acciones conocidas (spec regla 3, D-12). El catálogo lo cierra el servidor; una acción nueva es un cambio compatible. */
export const AUDIT_ACTIONS = [
  'role.create',
  'role.update',
  'role.delete',
  'role.permissions.update',
  'role-assignment.create',
  'role-assignment.delete',
  'notification-message.retry',
  'notification-preference.update',
  'audit-export.create',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number] | (string & {});

/** Tipos de recurso de las acciones conocidas. */
export const AUDIT_RESOURCE_TYPES = [
  'role',
  'role-assignment',
  'notification-message',
  'notification-preference',
  'audit-export',
] as const;
export type AuditResourceType = (typeof AUDIT_RESOURCE_TYPES)[number] | (string & {});

export const AUDIT_OUTCOMES = ['succeeded', 'denied'] as const;
export type KnownAuditOutcome = (typeof AUDIT_OUTCOMES)[number];
export type AuditOutcomeValue = KnownAuditOutcome | (string & {});

export type AuditActorType = 'user' | 'platform' | 'system' | (string & {});

export const AUDIT_CHANGE_KINDS = ['set', 'unset', 'updated', 'added', 'removed'] as const;
/** `unknown`: lo pone el cliente si recibe otra cosa. El texto recibido se descarta, porque podría ser un valor. */
export type AuditChangeKind = (typeof AUDIT_CHANGE_KINDS)[number] | 'unknown';

/** Nombre del campo y tipo de cambio. El tipo no tiene dónde poner un valor (spec regla 2). */
export interface AuditChange {
  field: string;
  change: AuditChangeKind;
}

export interface AuditEvent {
  id: OpaqueId;
  occurredAt: IsoInstant;
  actor: { type: AuditActorType; id: OpaqueId | null };
  action: AuditAction;
  resourceType: AuditResourceType;
  resourceId: OpaqueId | null;
  /** `null`: operación de plataforma. */
  tenantId: OpaqueId | null;
  companyId: OpaqueId | null;
  requestId: string | null;
  outcome: AuditOutcomeValue;
  /** Código interno del motivo; solo con `outcome: 'denied'`. */
  reason: string | null;
  changes: AuditChange[];
}

/** Filtros de §13.2. No hay filtro por tenant (spec regla 6): el ámbito lo pone el servidor con el contexto de la sesión. */
export interface AuditEventFilters {
  actorId?: OpaqueId;
  resourceType?: AuditResourceType;
  resourceId?: OpaqueId;
  action?: AuditAction;
  outcome?: KnownAuditOutcome;
  requestId?: string;
  from?: IsoInstant;
  to?: IsoInstant;
}

export type AuditEventSortField = 'occurredAt';

export interface AuditEventListParams extends AuditEventFilters, PaginationParams<AuditEventSortField> {}

/** Límites de la validación de §13.2. */
export const AUDIT_ID_MAX_LENGTH = 128;
/** El id de una asignación compone dos ids y `/` (`membershipId/roleId`). */
export const AUDIT_RESOURCE_ID_MAX_LENGTH = 2 * AUDIT_ID_MAX_LENGTH + 1;
export const AUDIT_DEFAULT_RANGE_DAYS = 30;
export const AUDIT_MAX_RANGE_DAYS = 366;

/** Id opaco admitido como filtro: no vacío, hasta `maxLength` caracteres y sin caracteres de control (§13.2). */
export function isAuditFilterId(value: string, maxLength: number = AUDIT_ID_MAX_LENGTH): boolean {
  return value.trim().length > 0 && value.length <= maxLength && !/\p{Cc}/u.test(value);
}
