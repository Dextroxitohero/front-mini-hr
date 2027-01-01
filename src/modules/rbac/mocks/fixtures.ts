/**
 * Datos mock tipados de 05-rbac según `contracts/API.md` §11 (`propuesto`). Provisionales hasta
 * BE-05 / ADR-004: los ids son opacos de ejemplo y el catálogo no es el definitivo del backend.
 */
import type { ApiErrorCode, ApiErrorEnvelope } from '@/shared/api';
import type { MockRole } from '@/shared/auth';
import {
  RBAC_ERROR_STATUS,
  type AuditEvent,
  type Permission,
  type PermissionKey,
  type RbacErrorCode,
  type Role,
  type RoleAssignment,
} from '../api/types';

export const MOCK_TENANT_ID = 'mock-tenant';
export const MOCK_OTHER_TENANT_ID = 'mock-other-tenant';

const CREATED = '2026-12-01T15:00:00.000Z';
const UPDATED = '2026-12-15T18:30:00.000Z';

/**
 * Catálogo mock (subconjunto ilustrativo). Claves únicas por ámbito (ADR-008 / §11.1): las de
 * plataforma llevan recurso con prefijo `platform-`. SuperAdmin no tiene permisos sobre datos
 * sensibles (regla 3).
 */
export const MOCK_PERMISSIONS: readonly Permission[] = [
  { key: 'platform-tenants:read', resource: 'platform-tenants', action: 'read', scope: 'platform', description: 'Ver tenants de la plataforma' },
  { key: 'platform-roles:read', resource: 'platform-roles', action: 'read', scope: 'platform', description: 'Ver roles de plataforma' },
  { key: 'platform-permissions:read', resource: 'platform-permissions', action: 'read', scope: 'platform', description: 'Ver el catálogo de permisos de plataforma' },
  { key: 'platform-audit:read', resource: 'platform-audit', action: 'read', scope: 'platform', description: 'Ver auditoría de plataforma' },
  { key: 'platform-audit:export', resource: 'platform-audit', action: 'export', scope: 'platform', description: 'Exportar auditoría de plataforma' },
  { key: 'roles:read', resource: 'roles', action: 'read', scope: 'tenant', description: 'Ver roles del tenant' },
  { key: 'roles:create', resource: 'roles', action: 'create', scope: 'tenant', description: 'Crear roles personalizados' },
  { key: 'roles:update', resource: 'roles', action: 'update', scope: 'tenant', description: 'Editar roles personalizados' },
  { key: 'roles:delete', resource: 'roles', action: 'delete', scope: 'tenant', description: 'Eliminar roles personalizados' },
  { key: 'permissions:read', resource: 'permissions', action: 'read', scope: 'tenant', description: 'Ver el catálogo de permisos' },
  { key: 'role-assignments:read', resource: 'role-assignments', action: 'read', scope: 'tenant', description: 'Ver asignaciones de roles' },
  { key: 'role-assignments:create', resource: 'role-assignments', action: 'create', scope: 'tenant', description: 'Asignar roles a membresías' },
  { key: 'role-assignments:delete', resource: 'role-assignments', action: 'delete', scope: 'tenant', description: 'Revocar roles de membresías' },
  { key: 'audit:read', resource: 'audit', action: 'read', scope: 'tenant', description: 'Ver bitácora de auditoría' },
  { key: 'audit:export', resource: 'audit', action: 'export', scope: 'tenant', description: 'Exportar bitácora de auditoría' },
  { key: 'notifications:read', resource: 'notifications', action: 'read', scope: 'tenant', description: 'Ver historial y estado de notificaciones' },
  { key: 'notifications:retry', resource: 'notifications', action: 'retry', scope: 'tenant', description: 'Reintentar notificaciones fallidas' },
  { key: 'employees:read', resource: 'employees', action: 'read', scope: 'company', description: 'Ver empleados de la empresa' },
  { key: 'profile:read', resource: 'profile', action: 'read', scope: 'self', description: 'Ver mi perfil' },
];

/** Roles de plataforma: solo `system`, sin tenant (regla 2). */
export const MOCK_PLATFORM_ROLES: readonly Role[] = [
  {
    id: 'role-platform-superadmin',
    name: 'SuperAdmin',
    description: 'Administra la plataforma. No accede a datos sensibles de los tenants.',
    type: 'system',
    scope: 'platform',
    tenantId: null,
    permissionKeys: ['platform-tenants:read', 'platform-roles:read', 'platform-permissions:read', 'platform-audit:read'],
    permissionCount: 4,
    createdAt: CREATED,
    updatedAt: CREATED,
  },
];

/** Roles del tenant mock (sistema + personalizados) y uno de otro tenant que nunca debe verse. */
export const MOCK_TENANT_ROLES: readonly Role[] = [
  {
    id: 'role-tenant-admin',
    name: 'Administrador',
    description: 'Administra el tenant: usuarios, roles y configuración.',
    type: 'system',
    scope: 'tenant',
    tenantId: MOCK_TENANT_ID,
    permissionKeys: [
      'roles:read',
      'roles:create',
      'roles:update',
      'roles:delete',
      'permissions:read',
      'role-assignments:read',
      'role-assignments:create',
      'role-assignments:delete',
      'audit:read',
      'notifications:read',
      'notifications:retry',
      'employees:read',
    ],
    permissionCount: 12,
    createdAt: CREATED,
    updatedAt: CREATED,
  },
  {
    id: 'role-tenant-employee',
    name: 'Empleado',
    description: 'Autoservicio del empleado.',
    type: 'system',
    scope: 'tenant',
    tenantId: MOCK_TENANT_ID,
    permissionKeys: ['profile:read'],
    permissionCount: 1,
    createdAt: CREATED,
    updatedAt: CREATED,
  },
  {
    id: 'role-tenant-supervisor',
    name: 'Supervisor de sede',
    description: 'Consulta empleados y roles de su sede.',
    type: 'custom',
    scope: 'tenant',
    tenantId: MOCK_TENANT_ID,
    permissionKeys: ['employees:read', 'roles:read'],
    permissionCount: 2,
    createdAt: CREATED,
    updatedAt: UPDATED,
  },
  {
    id: 'role-tenant-payroll',
    name: 'Nómina',
    type: 'custom',
    scope: 'tenant',
    tenantId: MOCK_TENANT_ID,
    permissionKeys: [],
    permissionCount: 0,
    createdAt: UPDATED,
    updatedAt: UPDATED,
  },
  {
    id: 'role-other-tenant-auditor',
    name: 'Auditor externo',
    description: 'Rol de otro tenant: el aislamiento impide verlo.',
    type: 'custom',
    scope: 'tenant',
    tenantId: MOCK_OTHER_TENANT_ID,
    permissionKeys: ['roles:read'],
    permissionCount: 1,
    createdAt: CREATED,
    updatedAt: CREATED,
  },
];

function concatRoles(...groups: readonly (readonly Role[])[]): readonly Role[] {
  return groups.flat();
}

/**
 * Todos los roles mock. La llamada va anotada como pura: un spread de arrays en el nivel superior
 * cuenta como efecto secundario para Rollup y mantendría los fixtures en el bundle aunque nadie los
 * use (FE-05-001-FIX: el build de production no debe contener fixtures RBAC).
 */
export const MOCK_ROLES: readonly Role[] = /* @__PURE__ */ concatRoles(MOCK_PLATFORM_ROLES, MOCK_TENANT_ROLES);

/**
 * Membresía ficticia. **No es un tipo del contrato**: el módulo de usuarios/membresías no existe todavía, y esto
 * solo permite elegir un `membershipId` en development/staging. `label` es un nombre inventado.
 */
export interface MockMembership {
  id: string;
  label: string;
  tenantId: string;
}

/** Membresías mock del tenant y una de otro tenant que nunca debe verse. */
export const MOCK_MEMBERSHIPS: readonly MockMembership[] = [
  { id: 'mock-membership-admin', label: 'Ana Torres (mock)', tenantId: MOCK_TENANT_ID },
  { id: 'mock-membership-employee', label: 'Luis Vega (mock)', tenantId: MOCK_TENANT_ID },
  { id: 'mock-membership-supervisor', label: 'Sara Ríos (mock)', tenantId: MOCK_TENANT_ID },
  { id: 'mock-membership-new', label: 'Nora Gil (mock)', tenantId: MOCK_TENANT_ID },
  { id: 'mock-membership-other-tenant', label: 'Omar Paz (mock)', tenantId: MOCK_OTHER_TENANT_ID },
];

/** Rol administrador del tenant mock: su última asignación no se puede revocar (regla 5). */
export const MOCK_TENANT_ADMIN_ROLE_ID = 'role-tenant-admin';

/**
 * Asignaciones activas mock (§11.1 `RoleAssignment`). Con ellas el mock responde `409 RBAC_ROLE_IN_USE`
 * al eliminar el rol (FE-05-007): «Supervisor de sede» está en uso; «Nómina» no y se puede eliminar.
 */
export const MOCK_ROLE_ASSIGNMENTS: readonly RoleAssignment[] = [
  { membershipId: 'mock-membership-admin', roleId: 'role-tenant-admin', assignedAt: CREATED, assignedBy: 'mock-superadmin' },
  { membershipId: 'mock-membership-employee', roleId: 'role-tenant-employee', assignedAt: CREATED, assignedBy: 'mock-tenant-admin' },
  { membershipId: 'mock-membership-supervisor', roleId: 'role-tenant-supervisor', assignedAt: UPDATED, assignedBy: 'mock-tenant-admin' },
];

/** Acciones de 12-audit (spec regla 3) y una que la UI no conoce, para ver que se muestra en crudo. */
const AUDIT_MOCK_ACTIONS: readonly (readonly [action: string, resourceId: string])[] = [
  ['role.create', 'role-tenant-supervisor'],
  ['role.permissions.update', 'role-tenant-supervisor'],
  ['role-assignment.create', 'role-tenant-supervisor'],
  ['role.create', 'role-tenant-payroll'],
  ['role.update', 'role-tenant-payroll'],
  ['role-assignment.create', 'role-tenant-payroll'],
  ['role-assignment.delete', 'role-tenant-payroll'],
  ['role.delete', 'mock-role-deleted'],
  ['role.archive', 'mock-role-deleted'],
];

function buildAuditEvents(count: number): readonly AuditEvent[] {
  return Array.from({ length: count }, (_, index) => {
    const [action, resourceId] = AUDIT_MOCK_ACTIONS[index % AUDIT_MOCK_ACTIONS.length]!;
    const number = String(index + 1).padStart(3, '0');
    return {
      id: `mock-audit-${number}`,
      occurredAt: new Date(Date.UTC(2026, 11, 1, 15, 0) + index * 7 * 3_600_000).toISOString(),
      actorId: 'mock-tenant-admin',
      action,
      resourceType: 'role',
      resourceId,
      tenantId: MOCK_TENANT_ID,
      requestId: `mock-req-${number}`,
    };
  });
}

function withOtherTenantEvent(events: readonly AuditEvent[]): readonly AuditEvent[] {
  return [
    ...events,
    {
      id: 'mock-audit-other-tenant',
      occurredAt: UPDATED,
      actorId: 'mock-other-tenant-admin',
      action: 'role.create',
      resourceType: 'role',
      resourceId: 'role-other-tenant-auditor',
      tenantId: MOCK_OTHER_TENANT_ID,
      requestId: 'mock-req-other-tenant',
    },
  ];
}

/**
 * Eventos de auditoría mock (§11.2, forma provisional hasta 12-audit): más de una página del tenant mock y uno de otro
 * tenant que nunca debe verse. Son fijos: las mutaciones del mock no generan eventos. Llamadas puras, como `MOCK_ROLES`.
 */
export const MOCK_AUDIT_EVENTS: readonly AuditEvent[] = /* @__PURE__ */ withOtherTenantEvent(/* @__PURE__ */ buildAuditEvents(27));

/**
 * Permisos efectivos mock por rol de sesión (FE-01-004). **Provisional** hasta ADR-004 / BE-05: el
 * backend real los resuelve por usuario + tenant + empresa (regla 7).
 * - `tenant_admin` → leer roles y catálogo de su tenant; editar/eliminar roles personalizados (FE-05-007);
 *   crear roles personalizados (FE-05-002); ver, asignar y revocar roles de membresías (FE-05-004); ver la auditoría
 *   (FE-05-006); ver y reintentar notificaciones (07-notifications, §12.4). A propósito no
 *   incluye todo el catálogo (`employees:read`, `profile:read`): permite probar la regla 6 (sin escalamiento).
 * - `superadmin` → leer roles, catálogo y auditoría de plataforma (`platform-*`, contexto `platform`), nunca datos
 *   de tenants ni claves de tenant (ADR-008: conjuntos disjuntos).
 * - `employee` → ninguno de este módulo.
 */
export const MOCK_EFFECTIVE_PERMISSIONS: Readonly<Record<MockRole, readonly PermissionKey[]>> = {
  tenant_admin: [
    'roles:read',
    'permissions:read',
    'roles:update',
    'roles:delete',
    'roles:create',
    'role-assignments:read',
    'role-assignments:create',
    'role-assignments:delete',
    'audit:read',
    'notifications:read',
    'notifications:retry',
  ],
  superadmin: ['platform-roles:read', 'platform-permissions:read', 'platform-audit:read'],
  employee: [],
};

/** Rol §11 que corresponde a cada rol de sesión mock (para `AuthorizationContext.roles`). */
export const MOCK_SESSION_ROLE_IDS: Readonly<Record<MockRole, string>> = {
  superadmin: 'role-platform-superadmin',
  tenant_admin: MOCK_TENANT_ADMIN_ROLE_ID,
  employee: 'role-tenant-employee',
};

const RBAC_ERROR_MESSAGES: Readonly<Record<RbacErrorCode, string>> = {
  RBAC_SYSTEM_ROLE_IMMUTABLE: 'Los roles de sistema no se pueden modificar.',
  RBAC_PRIVILEGE_ESCALATION: 'No puedes otorgar permisos o roles que no posees.',
  RBAC_SCOPE_MISMATCH: 'El rol no corresponde al ámbito de la membresía.',
  RBAC_UNKNOWN_PERMISSION: 'Hay permisos que no existen en el catálogo.',
  RBAC_LAST_ADMIN: 'No se puede quitar el último administrador activo.',
  RBAC_ROLE_IN_USE: 'El rol tiene asignaciones activas.',
};

const BASE_ERROR_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  UNAUTHENTICATED: 'Tu sesión no es válida. Inicia sesión de nuevo.',
  FORBIDDEN: 'No tienes permiso para realizar esta acción.',
  VALIDATION_FAILED: 'La solicitud contiene campos inválidos.',
  NOT_FOUND: 'No encontramos lo que buscas.',
  CONFLICT: 'Ya existe un rol con ese nombre.',
  SERVICE_UNAVAILABLE: 'El servicio no está disponible. Intenta de nuevo en unos momentos.',
  INTERNAL_ERROR: 'Ocurrió un error inesperado. Intenta de nuevo en unos momentos.',
};

/** Mensaje seguro (mock) para un código; nunca trazas ni datos internos. */
export function mockErrorMessage(code: ApiErrorCode): string {
  return (
    (RBAC_ERROR_MESSAGES as Readonly<Record<string, string>>)[code] ??
    BASE_ERROR_MESSAGES[code] ??
    BASE_ERROR_MESSAGES.INTERNAL_ERROR!
  );
}

/** Envelope §5 mock para cada código del módulo (§11.3), útil en pruebas de mutaciones posteriores. */
export function buildRbacErrorEnvelope(code: RbacErrorCode, requestId: string): ApiErrorEnvelope & { status: number } {
  return {
    status: RBAC_ERROR_STATUS[code],
    error: { code, message: mockErrorMessage(code), details: [], requestId },
  };
}
