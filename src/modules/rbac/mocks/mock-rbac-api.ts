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
import type { RbacApi, RbacRequestOptions } from '../api/rbac-api';
import {
  permissionsReadPermission,
  rolesReadPermission,
  type AuthorizationContext,
  type PermissionKey,
  type Role,
  type RoleListParams,
} from '../api/types';
import {
  MOCK_EFFECTIVE_PERMISSIONS,
  MOCK_PERMISSIONS,
  MOCK_ROLES,
  MOCK_SESSION_ROLE_IDS,
  mockErrorMessage,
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
  /** Roles en memoria (por defecto `MOCK_ROLES`); `[]` simula un tenant sin roles. */
  roles?: readonly Role[];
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

function compareRoles(sort: RoleListParams['sort']): (a: Role, b: Role) => number {
  const field = sort?.replace(/^-/, '') === 'createdAt' ? 'createdAt' : 'name';
  const direction = sort?.startsWith('-') ? -1 : 1;
  return (a, b) => {
    const primary = a[field].localeCompare(b[field], 'es');
    return (primary !== 0 ? primary : a.id.localeCompare(b.id)) * direction;
  };
}

export function createMockRbacApi({ session, latencyMs = 0, roles = MOCK_ROLES, failures = {} }: MockRbacApiOptions): RbacApi {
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

  function requirePermission(context: AuthorizationContext, permission: PermissionKey): void {
    if (!context.permissions.includes(permission)) {
      throw createMockError({ status: 403, code: 'FORBIDDEN' });
    }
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

      const limit = params.limit ?? PAGINATION_DEFAULT_LIMIT;
      if (!Number.isInteger(limit) || limit < 1 || limit > PAGINATION_MAX_LIMIT) {
        throw createMockError({ status: 400, code: 'VALIDATION_FAILED', details: [{ field: 'limit', issue: 'out_of_range' }] });
      }
      let offset = 0;
      if (params.cursor !== undefined) {
        offset = params.cursor.startsWith(CURSOR_PREFIX) ? Number(params.cursor.slice(CURSOR_PREFIX.length)) : Number.NaN;
        if (!Number.isInteger(offset) || offset < 0) {
          throw createMockError({ status: 400, code: 'VALIDATION_FAILED', details: [{ field: 'cursor', issue: 'invalid' }] });
        }
      }

      // Regla 2 y aislamiento: plataforma ve solo roles de plataforma; tenant, solo los de su tenant.
      const visible = roles
        .filter((role) =>
          context.scope === 'platform'
            ? role.scope === 'platform'
            : role.scope === 'tenant' && role.tenantId === context.tenantId,
        )
        .filter((role) => params.type === undefined || role.type === params.type)
        .sort(compareRoles(params.sort));

      const items = visible.slice(offset, offset + limit).map((role) => {
        // La lista no incluye `permissionKeys` (§11.1: solo en el detalle).
        const copy: Role = { ...role };
        delete copy.permissionKeys;
        return copy;
      });
      const nextOffset = offset + limit;
      const hasMore = nextOffset < visible.length;
      return { items, page: { limit, nextCursor: hasMore ? `${CURSOR_PREFIX}${nextOffset}` : null, hasMore } };
    },
  };
}
