/**
 * Adaptador mock de 05-rbac: emula el backend de §11 en memoria a partir de la sesión mock tipada
 * (FE-01-004). Provisional hasta BE-05 / ADR-004. Igual que el backend real, filtra por ámbito y
 * tenant y responde con `ApiError` conformes al envelope §5 (folio `requestId` incluido).
 */
import {
  ApiError,
  PAGINATION_DEFAULT_LIMIT,
  PAGINATION_MAX_LIMIT,
  generateRequestId,
  type ApiErrorCode,
  type ErrorDetail,
  type PaginatedResponse,
} from '@/shared/api';
import type { Session } from '@/shared/auth';
import { toAuditEvent, type RbacApi, type RbacRequestOptions } from '../api/rbac-api';
import {
  RBAC_ERROR_STATUS,
  ROLE_DESCRIPTION_MAX_LENGTH,
  ROLE_NAME_MAX_LENGTH,
  auditReadPermission,
  permissionsReadPermission,
  roleAssignmentsCreatePermission,
  roleAssignmentsDeletePermission,
  roleAssignmentsReadPermission,
  rolesCreatePermission,
  rolesDeletePermission,
  rolesReadPermission,
  rolesUpdatePermission,
  type AuditEvent,
  type AuthorizationContext,
  type PermissionKey,
  type Role,
  type RoleAssignment,
  type RoleListParams,
  type RoleUpdateInput,
} from '../api/types';
import {
  MOCK_AUDIT_EVENTS,
  MOCK_EFFECTIVE_PERMISSIONS,
  MOCK_MEMBERSHIPS,
  MOCK_PERMISSIONS,
  MOCK_ROLES,
  MOCK_ROLE_ASSIGNMENTS,
  MOCK_SESSION_ROLE_IDS,
  MOCK_TENANT_ADMIN_ROLE_ID,
  mockErrorMessage,
  type MockMembership,
} from './fixtures';

export type RbacMockOperation = keyof RbacApi;

/** Error forzado para una operación (envelope §5). */
export interface RbacMockFailure {
  status: number;
  code: ApiErrorCode;
  message?: string;
  details?: ErrorDetail[];
  requestId?: string;
}

export interface MockRbacApiOptions {
  /** Sesión mock activa; `null` → `401 UNAUTHENTICATED` como haría el backend. */
  session: Session | null;
  /** Latencia simulada en ms (0 = inmediata). Respeta `AbortSignal`. */
  latencyMs?: number;
  /**
   * Roles iniciales (por defecto `MOCK_ROLES`); `[]` simula un tenant sin roles. Se copian: las
   * mutaciones (`updateRole`, `setRolePermissions`, `deleteRole`) cambian solo el estado de esta instancia.
   */
  roles?: readonly Role[];
  /** Asignaciones activas (por defecto `MOCK_ROLE_ASSIGNMENTS`); un rol asignado no se elimina (409). */
  assignments?: readonly RoleAssignment[];
  /** Membresías conocidas por el "servidor" (por defecto `MOCK_MEMBERSHIPS`); otra → `404 NOT_FOUND`. */
  memberships?: readonly MockMembership[];
  /** Eventos de auditoría (por defecto `MOCK_AUDIT_EVENTS`). Las mutaciones del mock no añaden ninguno. */
  auditEvents?: readonly AuditEvent[];
  /** Fuerza un error en una o varias operaciones. */
  failures?: Partial<Record<RbacMockOperation, RbacMockFailure>>;
}

const CURSOR_PREFIX = 'mock-cursor:';

export function createMockError(failure: RbacMockFailure): ApiError {
  const requestId = failure.requestId ?? generateRequestId();
  return new ApiError({
    status: failure.status,
    code: failure.code,
    message: failure.message ?? mockErrorMessage(failure.code),
    details: failure.details ?? [],
    requestId,
    requestIdSource: 'body',
    clientRequestId: requestId,
  });
}

function abortedError(): ApiError {
  const requestId = generateRequestId();
  return new ApiError({
    status: 0,
    code: 'ABORTED',
    message: 'La solicitud se canceló.',
    requestId,
    requestIdSource: 'client',
    clientRequestId: requestId,
    isClientError: true,
  });
}

function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(abortedError());
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortedError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Contexto de autorización derivado de la sesión mock (provisional, ver fixtures). */
export function deriveAuthorizationContext(session: Session): AuthorizationContext {
  const permissions = new Set<PermissionKey>();
  for (const role of session.roles) {
    for (const key of MOCK_EFFECTIVE_PERMISSIONS[role]) {
      permissions.add(key);
    }
  }
  const roles = session.roles.flatMap((role) => {
    const found = MOCK_ROLES.find((candidate) => candidate.id === MOCK_SESSION_ROLE_IDS[role]);
    return found ? [{ id: found.id, name: found.name, type: found.type }] : [];
  });
  return {
    userId: session.userId,
    scope: session.scope,
    tenantId: session.scope === 'platform' ? null : session.tenantId,
    companyIds: [],
    roles,
    permissions: [...permissions],
  };
}

/** Membresías del tenant de la sesión, para elegir una en la UI; en plataforma o sin sesión, ninguna. */
export function listMockMemberships(session: Session | null): MockMembership[] {
  if (!session || session.scope === 'platform') {
    return [];
  }
  return MOCK_MEMBERSHIPS.filter((membership) => membership.tenantId === session.tenantId);
}

function compareRoles(sort: RoleListParams['sort']): (a: Role, b: Role) => number {
  const field = sort?.replace(/^-/, '') === 'createdAt' ? 'createdAt' : 'name';
  const direction = sort?.startsWith('-') ? -1 : 1;
  return (a, b) => {
    const primary = a[field].localeCompare(b[field], 'es');
    return (primary !== 0 ? primary : a.id.localeCompare(b.id)) * direction;
  };
}

/** Regla 2 y aislamiento: plataforma ve solo roles de plataforma; tenant, solo los de su tenant. */
function isVisibleIn(context: AuthorizationContext, role: Role): boolean {
  return context.scope === 'platform'
    ? role.scope === 'platform'
    : role.scope === 'tenant' && role.tenantId === context.tenantId;
}

/** Validación de DTO como la haría el backend (`400 VALIDATION_FAILED` con `details` por campo). */
function validateRoleInput(input: RoleUpdateInput, { nameRequired }: { nameRequired: boolean }): ErrorDetail[] {
  const details: ErrorDetail[] = [];
  if (input.name !== undefined || nameRequired) {
    const name = (input.name ?? '').trim();
    if (name.length === 0 || name.length > ROLE_NAME_MAX_LENGTH) {
      details.push({ field: 'name', issue: name.length === 0 ? 'required' : 'too_long' });
    }
  }
  if (input.description !== undefined && input.description.length > ROLE_DESCRIPTION_MAX_LENGTH) {
    details.push({ field: 'description', issue: 'too_long' });
  }
  return details;
}

/** Página §6 con cursor opaco; `limit` o `cursor` inválidos → `400 VALIDATION_FAILED`. */
function paginate<T>(all: readonly T[], { limit = PAGINATION_DEFAULT_LIMIT, cursor }: { limit?: number; cursor?: string }): PaginatedResponse<T> {
  if (!Number.isInteger(limit) || limit < 1 || limit > PAGINATION_MAX_LIMIT) {
    throw createMockError({ status: 400, code: 'VALIDATION_FAILED', details: [{ field: 'limit', issue: 'out_of_range' }] });
  }
  let offset = 0;
  if (cursor !== undefined) {
    offset = cursor.startsWith(CURSOR_PREFIX) ? Number(cursor.slice(CURSOR_PREFIX.length)) : Number.NaN;
    if (!Number.isInteger(offset) || offset < 0) {
      throw createMockError({ status: 400, code: 'VALIDATION_FAILED', details: [{ field: 'cursor', issue: 'invalid' }] });
    }
  }
  const nextOffset = offset + limit;
  const hasMore = nextOffset < all.length;
  return {
    items: all.slice(offset, nextOffset),
    page: { limit, nextCursor: hasMore ? `${CURSOR_PREFIX}${nextOffset}` : null, hasMore },
  };
}

export function createMockRbacApi({
  session,
  latencyMs = 0,
  roles: initialRoles = MOCK_ROLES,
  assignments: initialAssignments = MOCK_ROLE_ASSIGNMENTS,
  memberships = MOCK_MEMBERSHIPS,
  auditEvents = MOCK_AUDIT_EVENTS,
  failures = {},
}: MockRbacApiOptions): RbacApi {
  // Estado en memoria de esta instancia (el "servidor" simulado).
  let roles: Role[] = initialRoles.map((role) => ({ ...role }));
  let assignments: RoleAssignment[] = initialAssignments.map((assignment) => ({ ...assignment }));
  let createdCount = 0;

  /** Nombre único por tenant (sin distinguir mayúsculas ni acentos) → `409 CONFLICT` en `name`. */
  function assertUniqueName(context: AuthorizationContext, name: string, exceptRoleId: string | null): void {
    const taken = roles.some(
      (other) =>
        other.id !== exceptRoleId &&
        isVisibleIn(context, other) &&
        other.name.localeCompare(name, 'es', { sensitivity: 'base' }) === 0,
    );
    if (taken) {
      throw createMockError({ status: 409, code: 'CONFLICT', details: [{ field: 'name', issue: 'duplicate' }] });
    }
  }

  async function begin(operation: RbacMockOperation, { signal }: RbacRequestOptions): Promise<AuthorizationContext> {
    await wait(latencyMs, signal);
    const failure = failures[operation];
    if (failure) {
      throw createMockError(failure);
    }
    if (!session) {
      throw createMockError({ status: 401, code: 'UNAUTHENTICATED' });
    }
    return deriveAuthorizationContext(session);
  }

  /** `null` = §11 no define clave para el ámbito → `403` como haría el backend. */
  function requirePermission(context: AuthorizationContext, permission: PermissionKey | null): void {
    if (permission === null || !context.permissions.includes(permission)) {
      throw createMockError({ status: 403, code: 'FORBIDDEN' });
    }
  }

  /** Rol del ámbito del actor. Uno de otro tenant (o ámbito) responde `404 NOT_FOUND`, sin revelar que existe. */
  function findVisibleRole(context: AuthorizationContext, roleId: string): Role {
    const role = roles.find((candidate) => candidate.id === roleId);
    if (!role || !isVisibleIn(context, role)) {
      throw createMockError({ status: 404, code: 'NOT_FOUND' });
    }
    return role;
  }

  /** Membresía del tenant del actor; de otro tenant o inexistente → `404 NOT_FOUND`. */
  function requireMembership(context: AuthorizationContext, membershipId: string): void {
    if (!memberships.some(({ id, tenantId }) => id === membershipId && tenantId === context.tenantId)) {
      throw createMockError({ status: 404, code: 'NOT_FOUND' });
    }
  }

  /** Como `findVisibleRole`, pero un rol `system` responde `422 RBAC_SYSTEM_ROLE_IMMUTABLE` (regla 4). */
  function findMutableRole(context: AuthorizationContext, roleId: string): Role {
    const role = findVisibleRole(context, roleId);
    if (role.type === 'system') {
      throw createMockError({ status: RBAC_ERROR_STATUS.RBAC_SYSTEM_ROLE_IMMUTABLE, code: 'RBAC_SYSTEM_ROLE_IMMUTABLE' });
    }
    return role;
  }

  return {
    async getEffectivePermissions(options = {}) {
      return begin('getEffectivePermissions', options);
    },

    async listPermissions(options = {}) {
      const context = await begin('listPermissions', options);
      requirePermission(context, permissionsReadPermission(context.scope));
      // §11.2: permisos asignables en el ámbito activo (plataforma: `platform`; tenant: `tenant`/`company`/`self`).
      const items = MOCK_PERMISSIONS.filter((permission) =>
        context.scope === 'platform' ? permission.scope === 'platform' : permission.scope !== 'platform',
      );
      return { items: items.map((permission) => ({ ...permission })) };
    },

    async listRoles(params = {}, options = {}): Promise<PaginatedResponse<Role>> {
      const context = await begin('listRoles', options);
      requirePermission(context, rolesReadPermission(context.scope));

      const visible = roles
        .filter((role) => isVisibleIn(context, role))
        .filter((role) => params.type === undefined || role.type === params.type)
        .sort(compareRoles(params.sort));

      const { items, page } = paginate(visible, params);
      const summaries = items.map((role) => {
        // La lista no incluye `permissionKeys` (§11.1: solo en el detalle).
        const copy: Role = { ...role };
        delete copy.permissionKeys;
        return copy;
      });
      return { items: summaries, page };
    },

    async getRole(roleId, options = {}) {
      const context = await begin('getRole', options);
      requirePermission(context, rolesReadPermission(context.scope));
      const role = findVisibleRole(context, roleId);
      return { ...role, permissionKeys: [...(role.permissionKeys ?? [])] };
    },

    async createRole(input, options = {}) {
      const context = await begin('createRole', options);
      requirePermission(context, rolesCreatePermission(context.scope));

      const details = validateRoleInput(input, { nameRequired: true });
      if (details.length > 0) {
        throw createMockError({ status: 400, code: 'VALIDATION_FAILED', details });
      }
      const permissionKeys = input.permissionKeys ?? [];
      // Regla 6: solo se otorgan permisos que el actor posee (nunca de plataforma en un rol de tenant).
      if (permissionKeys.some((key) => !context.permissions.includes(key) || key.startsWith('platform-'))) {
        throw createMockError({ status: RBAC_ERROR_STATUS.RBAC_PRIVILEGE_ESCALATION, code: 'RBAC_PRIVILEGE_ESCALATION' });
      }
      const name = input.name.trim();
      assertUniqueName(context, name, null);

      const now = new Date().toISOString();
      createdCount += 1;
      const created: Role = {
        id: `mock-role-created-${createdCount}`,
        name,
        ...(input.description ? { description: input.description } : {}),
        type: 'custom',
        scope: 'tenant',
        // Aislamiento: el tenant sale del contexto de la sesión, nunca del cuerpo.
        tenantId: context.tenantId,
        permissionKeys: [...permissionKeys],
        permissionCount: permissionKeys.length,
        createdAt: now,
        updatedAt: now,
      };
      roles = [...roles, created];
      return { ...created };
    },

    async updateRole(roleId, input, options = {}) {
      const context = await begin('updateRole', options);
      requirePermission(context, rolesUpdatePermission(context.scope));
      const role = findMutableRole(context, roleId);

      const details = validateRoleInput(input, { nameRequired: false });
      if (details.length > 0) {
        throw createMockError({ status: 400, code: 'VALIDATION_FAILED', details });
      }
      const name = input.name?.trim();
      if (name !== undefined) {
        assertUniqueName(context, name, role.id);
      }

      const updated: Role = {
        ...role,
        ...(name !== undefined ? { name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        updatedAt: new Date().toISOString(),
      };
      roles = roles.map((candidate) => (candidate.id === role.id ? updated : candidate));
      return { ...updated };
    },

    async setRolePermissions(roleId, input, options = {}) {
      const context = await begin('setRolePermissions', options);
      requirePermission(context, rolesUpdatePermission(context.scope));
      const role = findMutableRole(context, roleId);

      // §11.4: `permissionKeys` es obligatorio en PUT y es un array de strings; los duplicados se ignoran.
      const requested: unknown = input.permissionKeys;
      if (!Array.isArray(requested) || requested.some((key) => typeof key !== 'string')) {
        const issue = requested === undefined ? 'required' : 'invalid_type';
        throw createMockError({ status: 400, code: 'VALIDATION_FAILED', details: [{ field: 'permissionKeys', issue }] });
      }
      const next = [...new Set(input.permissionKeys)];
      const current = new Set(role.permissionKeys ?? []);

      const unknown = next.filter((key) => !MOCK_PERMISSIONS.some((permission) => permission.key === key));
      if (unknown.length > 0) {
        throw createMockError({
          status: RBAC_ERROR_STATUS.RBAC_UNKNOWN_PERMISSION,
          code: 'RBAC_UNKNOWN_PERMISSION',
          details: unknown.map((key) => ({ field: 'permissionKeys', issue: 'unknown_permission', key })),
        });
      }
      // Regla 6: «otorgar» = añadir una clave que el rol no tenía. Conservar una que ya tenía no escala
      // privilegios (el PUT es reemplazo total y debe reenviarla). Las de plataforma nunca caben en un rol de tenant.
      if (next.some((key) => key.startsWith('platform-') || (!current.has(key) && !context.permissions.includes(key)))) {
        throw createMockError({ status: RBAC_ERROR_STATUS.RBAC_PRIVILEGE_ESCALATION, code: 'RBAC_PRIVILEGE_ESCALATION' });
      }

      if (next.length === current.size && next.every((key) => current.has(key))) {
        return { ...role, permissionKeys: next };
      }
      const updated: Role = {
        ...role,
        permissionKeys: next,
        permissionCount: next.length,
        updatedAt: new Date().toISOString(),
      };
      roles = roles.map((candidate) => (candidate.id === role.id ? updated : candidate));
      return { ...updated, permissionKeys: [...next] };
    },

    async deleteRole(roleId, options = {}) {
      const context = await begin('deleteRole', options);
      requirePermission(context, rolesDeletePermission(context.scope));
      const role = findMutableRole(context, roleId);
      if (assignments.some((assignment) => assignment.roleId === role.id)) {
        throw createMockError({ status: RBAC_ERROR_STATUS.RBAC_ROLE_IN_USE, code: 'RBAC_ROLE_IN_USE' });
      }
      roles = roles.filter((candidate) => candidate.id !== role.id);
    },

    async listRoleAssignments(membershipId, options = {}) {
      const context = await begin('listRoleAssignments', options);
      requirePermission(context, roleAssignmentsReadPermission(context.scope));
      requireMembership(context, membershipId);
      return { items: assignments.filter((item) => item.membershipId === membershipId).map((item) => ({ ...item })) };
    },

    async createRoleAssignment({ membershipId, roleId }, options = {}) {
      const context = await begin('createRoleAssignment', options);
      requirePermission(context, roleAssignmentsCreatePermission(context.scope));
      requireMembership(context, membershipId);
      // Regla 2: un rol de plataforma nunca se asigna a una membresía de tenant.
      if (roles.some((candidate) => candidate.id === roleId && candidate.scope === 'platform')) {
        throw createMockError({ status: RBAC_ERROR_STATUS.RBAC_SCOPE_MISMATCH, code: 'RBAC_SCOPE_MISMATCH' });
      }
      const role = findVisibleRole(context, roleId);
      const existing = assignments.find((item) => item.membershipId === membershipId && item.roleId === roleId);
      if (existing) {
        // Idempotente (`200`): no otorga nada nuevo.
        return { ...existing };
      }
      if ((role.permissionKeys ?? []).some((key) => !context.permissions.includes(key))) {
        throw createMockError({ status: RBAC_ERROR_STATUS.RBAC_PRIVILEGE_ESCALATION, code: 'RBAC_PRIVILEGE_ESCALATION' });
      }
      const created: RoleAssignment = {
        membershipId,
        roleId,
        assignedAt: new Date().toISOString(),
        assignedBy: context.userId,
      };
      assignments = [...assignments, created];
      return { ...created };
    },

    async deleteRoleAssignment({ membershipId, roleId }, options = {}) {
      const context = await begin('deleteRoleAssignment', options);
      requirePermission(context, roleAssignmentsDeletePermission(context.scope));
      requireMembership(context, membershipId);
      findVisibleRole(context, roleId);
      const isTarget = (item: RoleAssignment) => item.membershipId === membershipId && item.roleId === roleId;
      if (!assignments.some(isTarget)) {
        return;
      }
      // Regla 5: siempre queda al menos un administrador del tenant.
      if (roleId === MOCK_TENANT_ADMIN_ROLE_ID && assignments.filter((item) => item.roleId === roleId).length === 1) {
        throw createMockError({ status: RBAC_ERROR_STATUS.RBAC_LAST_ADMIN, code: 'RBAC_LAST_ADMIN' });
      }
      assignments = assignments.filter((item) => !isTarget(item));
    },

    async listAuditEvents({ resourceType, limit, cursor }, options = {}) {
      const context = await begin('listAuditEvents', options);
      requirePermission(context, auditReadPermission(context.scope));
      // Lo más reciente primero, con desempate por id (§6). Solo eventos del tenant de la sesión.
      const visible = auditEvents
        .filter((event) => event.tenantId === context.tenantId && event.resourceType === resourceType)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));
      const { items, page } = paginate(visible, { limit, cursor });
      return { items: items.map(toAuditEvent), page };
    },
  };
}
