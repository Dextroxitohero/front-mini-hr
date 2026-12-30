/**
 * Tipos de 05-rbac escritos a mano desde `contracts/API.md` §11 (estado **`propuesto`**).
 * Si §11 cambia antes de aprobarse, estos tipos se actualizan junto con los mocks. Cuando exista el
 * OpenAPI generado (D-API-5) se sustituirán por los generados manteniendo los mismos nombres.
 */
import type { IsoInstant, OpaqueId, PaginationParams } from '@/shared/api';
import type { PermissionKey } from '@/shared/auth';

/** Ámbito de un permiso del catálogo (§11.1). */
export type PermissionScope = 'platform' | 'tenant' | 'company' | 'self';

/** Ámbito de un rol: los de plataforma y los de tenant son conjuntos separados (spec regla 2). */
export type RoleScope = 'platform' | 'tenant';

/** `system`: protegido, no editable ni eliminable (regla 4). `custom`: definido por el tenant. */
export type RoleType = 'system' | 'custom';

/** Contexto activo en `AuthorizationContext.scope`. */
export type AuthorizationScope = 'platform' | 'tenant' | 'self';

/** Clave `recurso:acción` (p. ej. `roles:read`). El catálogo real lo publica el backend. */
export type { PermissionKey };

export interface Permission {
  key: PermissionKey;
  resource: string;
  action: string;
  scope: PermissionScope;
  description: string;
}

export interface Role {
  id: OpaqueId;
  name: string;
  description?: string;
  type: RoleType;
  scope: RoleScope;
  /** `null` en roles de plataforma. */
  tenantId: OpaqueId | null;
  /** Solo en `GET /roles/{roleId}`; ausente en la lista. */
  permissionKeys?: PermissionKey[];
  permissionCount: number;
  createdAt: IsoInstant;
  updatedAt: IsoInstant;
}

export interface RoleAssignment {
  membershipId: OpaqueId;
  roleId: OpaqueId;
  assignedAt: IsoInstant;
  assignedBy: OpaqueId;
}

/** Respuesta de `GET /role-assignments?membershipId=` (§11.2), sin paginar. */
export interface RoleAssignmentList {
  items: RoleAssignment[];
}

/** Cuerpo de `POST /role-assignments` (§11.2). Nunca lleva `tenantId`: lo decide el backend por la sesión. */
export interface RoleAssignmentInput {
  membershipId: OpaqueId;
  roleId: OpaqueId;
}

export interface AuthorizationContextRole {
  id: OpaqueId;
  name: string;
  type: RoleType;
}

/** Respuesta de `GET /api/v1/permissions/effective`. Solo UX: el backend vuelve a autorizar. */
export interface AuthorizationContext {
  userId: OpaqueId;
  scope: AuthorizationScope;
  tenantId: OpaqueId | null;
  companyIds: OpaqueId[];
  roles: AuthorizationContextRole[];
  permissions: PermissionKey[];
}

export interface PermissionCatalog {
  items: Permission[];
}

/**
 * Tipo de recurso por el que se filtra `GET /audit-events` (§11.2). La vista de FE-05-006 solo pide `role`, que cubre roles,
 * sus permisos y sus asignaciones.
 */
export type AuditResourceType = 'role';

/**
 * Evento de auditoría (§11.2). **Provisional**: el endpoint depende de 12-audit, que fijará la forma definitiva. No lleva
 * valores anteriores ni nuevos, cuerpos de petición ni datos personales; la UI tampoco muestra nada fuera de este tipo.
 */
export interface AuditEvent {
  id: OpaqueId;
  occurredAt: IsoInstant;
  actorId: OpaqueId;
  /** Texto abierto: los nombres de acción son provisionales hasta 12-audit (ver `auditActionLabel`). */
  action: string;
  resourceType: string;
  resourceId: OpaqueId;
  tenantId: OpaqueId;
  requestId: string;
}

/** Consulta de `GET /audit-events` (§11.2). El contrato no define `sort`: el orden lo decide el backend. */
export interface AuditEventListParams extends Pick<PaginationParams, 'limit' | 'cursor'> {
  resourceType: AuditResourceType;
}

/** Campos de orden permitidos en `GET /roles` (§11.2). */
export type RoleSortField = 'name' | 'createdAt';

export interface RoleListParams extends PaginationParams<RoleSortField> {
  type?: RoleType;
}

/**
 * Cuerpo de `POST /api/v1/roles` (§11.2). `permissionKeys` es opcional en el contrato; el formulario de
 * FE-05-002 no lo envía (la edición de permisos es FE-05-003): el rol nace sin permisos. Nunca lleva
 * `tenantId`: el backend lo toma del contexto de la sesión.
 */
export interface RoleCreateInput {
  name: string;
  description?: string;
  permissionKeys?: PermissionKey[];
}

/** Cuerpo de `PATCH /api/v1/roles/{roleId}` (§11.2). Lo usa el formulario de FE-05-002. */
export interface RoleUpdateInput {
  name?: string;
  description?: string;
}

/** Cuerpo de `PUT /api/v1/roles/{roleId}/permissions` (§11.2): **reemplazo total** e idempotente. */
export interface RolePermissionsInput {
  permissionKeys: PermissionKey[];
}

/** Límites de los campos del rol (criterio FE-05-002): `name` 1–80 sin solo espacios, `description` ≤ 500. */
export const ROLE_NAME_MAX_LENGTH = 80;
export const ROLE_DESCRIPTION_MAX_LENGTH = 500;

/**
 * Permisos usados por esta pantalla (§11.2). Claves únicas por ámbito (ADR-008): en el contexto
 * `platform` se usan las claves con prefijo `platform-`; `roles:*` son solo de tenant.
 */
export const RBAC_PERMISSIONS = {
  rolesRead: 'roles:read',
  permissionsRead: 'permissions:read',
  platformRolesRead: 'platform-roles:read',
  platformPermissionsRead: 'platform-permissions:read',
  rolesCreate: 'roles:create',
  rolesUpdate: 'roles:update',
  rolesDelete: 'roles:delete',
  roleAssignmentsRead: 'role-assignments:read',
  roleAssignmentsCreate: 'role-assignments:create',
  roleAssignmentsDelete: 'role-assignments:delete',
  auditRead: 'audit:read',
} as const satisfies Record<string, PermissionKey>;

/**
 * Permiso para crear roles (`POST /roles`) en el ámbito activo, o `null` si §11 no lo define. Solo existe
 * `roles:create` (tenant); en plataforma no se crean roles desde la UI (mismo criterio que FE-05-007).
 */
export function rolesCreatePermission(scope: AuthorizationScope): PermissionKey | null {
  return scope === 'platform' ? null : RBAC_PERMISSIONS.rolesCreate;
}

/**
 * Permiso para editar roles (`PATCH /roles/{roleId}`) en el ámbito activo, o `null` si §11 no define
 * clave para ese ámbito. §11.2 solo define `roles:update` (tenant) y no existe `platform-roles:update`:
 * en plataforma la pantalla es de solo lectura (ambigüedad reportada en FE-05-007).
 */
export function rolesUpdatePermission(scope: AuthorizationScope): PermissionKey | null {
  return scope === 'platform' ? null : RBAC_PERMISSIONS.rolesUpdate;
}

/** Igual que `rolesUpdatePermission` para `DELETE /roles/{roleId}` (`roles:delete`, solo tenant). */
export function rolesDeletePermission(scope: AuthorizationScope): PermissionKey | null {
  return scope === 'platform' ? null : RBAC_PERMISSIONS.rolesDelete;
}

/** Permiso para leer roles (`GET /roles`) en el ámbito del contexto activo (§11.2). */
export function rolesReadPermission(scope: AuthorizationScope): PermissionKey {
  return scope === 'platform' ? RBAC_PERMISSIONS.platformRolesRead : RBAC_PERMISSIONS.rolesRead;
}

/** Permiso para leer el catálogo asignable (`GET /permissions`) en el ámbito del contexto activo (§11.2). */
export function permissionsReadPermission(scope: AuthorizationScope): PermissionKey {
  return scope === 'platform' ? RBAC_PERMISSIONS.platformPermissionsRead : RBAC_PERMISSIONS.permissionsRead;
}

/**
 * Permisos de asignación de roles (§11.2) en el ámbito activo, o `null` si §11 no los define. Solo existen claves
 * de tenant: no hay `platform-role-assignments:*`, así que en plataforma no se ve, asigna ni revoca nada.
 */
export function roleAssignmentsReadPermission(scope: AuthorizationScope): PermissionKey | null {
  return scope === 'platform' ? null : RBAC_PERMISSIONS.roleAssignmentsRead;
}

export function roleAssignmentsCreatePermission(scope: AuthorizationScope): PermissionKey | null {
  return scope === 'platform' ? null : RBAC_PERMISSIONS.roleAssignmentsCreate;
}

export function roleAssignmentsDeletePermission(scope: AuthorizationScope): PermissionKey | null {
  return scope === 'platform' ? null : RBAC_PERMISSIONS.roleAssignmentsDelete;
}

/**
 * Permiso para ver la auditoría (`GET /audit-events`). `audit:read` existe solo en el ámbito tenant: no hay
 * `platform-audit:read`, y en `self` tampoco aplica.
 */
export function auditReadPermission(scope: AuthorizationScope): PermissionKey | null {
  return scope === 'tenant' ? RBAC_PERMISSIONS.auditRead : null;
}

/** Códigos de error del módulo (§11.3). */
export const RBAC_ERROR_CODES = [
  'RBAC_SYSTEM_ROLE_IMMUTABLE',
  'RBAC_PRIVILEGE_ESCALATION',
  'RBAC_SCOPE_MISMATCH',
  'RBAC_UNKNOWN_PERMISSION',
  'RBAC_LAST_ADMIN',
  'RBAC_ROLE_IN_USE',
] as const;

export type RbacErrorCode = (typeof RBAC_ERROR_CODES)[number];

/** Estado HTTP de cada código del módulo (§11.3). */
export const RBAC_ERROR_STATUS: Readonly<Record<RbacErrorCode, number>> = {
  RBAC_SYSTEM_ROLE_IMMUTABLE: 422,
  RBAC_PRIVILEGE_ESCALATION: 422,
  RBAC_SCOPE_MISMATCH: 422,
  RBAC_UNKNOWN_PERMISSION: 422,
  RBAC_LAST_ADMIN: 409,
  RBAC_ROLE_IN_USE: 409,
};
