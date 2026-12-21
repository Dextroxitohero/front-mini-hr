import { isApiError } from '@/shared/api';
import { MOCK_SESSIONS } from '@/shared/auth';
import { RBAC_ERROR_CODES, RBAC_ERROR_STATUS } from '../api';
import {
  MOCK_EFFECTIVE_PERMISSIONS,
  MOCK_OTHER_TENANT_ID,
  MOCK_PERMISSIONS,
  MOCK_TENANT_ID,
  MOCK_TENANT_ROLES,
  buildRbacErrorEnvelope,
  createMockRbacApi,
  deriveAuthorizationContext,
  mockErrorMessage,
} from '../mocks';

async function captureError(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (isApiError(error)) {
      return error;
    }
    throw error;
  }
  throw new Error('se esperaba un ApiError');
}

describe('deriveAuthorizationContext (provisional hasta ADR-004)', () => {
  it('tenant_admin obtiene roles:read, permissions:read, roles:update y roles:delete en su tenant', () => {
    expect(deriveAuthorizationContext(MOCK_SESSIONS.tenantAdmin)).toEqual({
      userId: 'mock-tenant-admin',
      scope: 'tenant',
      tenantId: MOCK_TENANT_ID,
      companyIds: [],
      roles: [{ id: 'role-tenant-admin', name: 'Administrador', type: 'system' }],
      permissions: ['roles:read', 'permissions:read', 'roles:update', 'roles:delete', 'roles:create'],
    });
  });

  it('superadmin opera en plataforma sin tenant y solo con claves platform-* (ADR-008)', () => {
    const context = deriveAuthorizationContext(MOCK_SESSIONS.superadmin);
    expect(context.scope).toBe('platform');
    expect(context.tenantId).toBeNull();
    expect(context.permissions).toEqual(['platform-roles:read', 'platform-permissions:read']);
    expect(context.permissions).not.toContain('roles:read');
    expect(context.permissions).not.toContain('permissions:read');
  });

  it('las claves de los permisos efectivos de plataforma existen en el catálogo de plataforma', () => {
    const platformKeys = MOCK_PERMISSIONS.filter((permission) => permission.scope === 'platform').map((p) => p.key);
    for (const key of MOCK_EFFECTIVE_PERMISSIONS.superadmin) {
      expect(platformKeys).toContain(key);
    }
    // Claves únicas por ámbito: ninguna clave de tenant usa el prefijo platform- y viceversa.
    for (const permission of MOCK_PERMISSIONS) {
      expect(permission.key.startsWith('platform-')).toBe(permission.scope === 'platform');
      expect(permission.key).toBe(`${permission.resource}:${permission.action}`);
    }
    expect(new Set(MOCK_PERMISSIONS.map((p) => p.key)).size).toBe(MOCK_PERMISSIONS.length);
  });

  it('employee no tiene permisos del módulo', () => {
    expect(deriveAuthorizationContext(MOCK_SESSIONS.employee).permissions).toEqual([]);
  });
});

describe('createMockRbacApi', () => {
  it('sin sesión responde 401 UNAUTHENTICATED con folio', async () => {
    const error = await captureError(createMockRbacApi({ session: null }).getEffectivePermissions());
    expect(error.status).toBe(401);
    expect(error.code).toBe('UNAUTHENTICATED');
    expect(error.requestId).toEqual(expect.any(String));
    expect(error.requestIdSource).toBe('body');
  });

  it('lista solo roles del tenant de la sesión (aislamiento), ordenados por nombre', async () => {
    const page = await createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin }).listRoles({ sort: 'name' });
    expect(page.items.map((role) => role.name)).toEqual(['Administrador', 'Empleado', 'Nómina', 'Supervisor de sede']);
    expect(page.items.every((role) => role.tenantId === MOCK_TENANT_ID)).toBe(true);
    expect(page.items.some((role) => role.tenantId === MOCK_OTHER_TENANT_ID)).toBe(false);
    expect(page.page).toEqual({ limit: 20, nextCursor: null, hasMore: false });
  });

  it('la lista no incluye permissionKeys aunque el dato en memoria los tenga', async () => {
    const roles = [{ ...MOCK_TENANT_ROLES[0]!, permissionKeys: ['roles:read'] }];
    const page = await createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, roles }).listRoles();
    expect(page.items[0]).not.toHaveProperty('permissionKeys');
  });

  it('en plataforma solo ve roles de plataforma (regla 2)', async () => {
    const page = await createMockRbacApi({ session: MOCK_SESSIONS.superadmin }).listRoles();
    expect(page.items.map((role) => role.name)).toEqual(['SuperAdmin']);
    expect(page.items.every((role) => role.scope === 'platform' && role.tenantId === null)).toBe(true);
  });

  it('pagina por cursor opaco y filtra por tipo', async () => {
    const api = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin });
    const first = await api.listRoles({ limit: 3, sort: '-createdAt' });
    expect(first.items).toHaveLength(3);
    expect(first.items[0]!.name).toBe('Nómina');
    expect(first.page.hasMore).toBe(true);
    const second = await api.listRoles({ limit: 3, sort: '-createdAt', cursor: first.page.nextCursor! });
    expect(second.items).toHaveLength(1);
    expect(second.page).toEqual({ limit: 3, nextCursor: null, hasMore: false });

    const custom = await api.listRoles({ type: 'custom' });
    expect(custom.items.map((role) => role.type)).toEqual(['custom', 'custom']);
  });

  it.each([
    [{ limit: 0 }, 'limit'],
    [{ limit: 101 }, 'limit'],
    [{ cursor: 'inventado' }, 'cursor'],
    [{ cursor: 'mock-cursor:-1' }, 'cursor'],
  ])('parámetros inválidos %j → 400 VALIDATION_FAILED', async (params, field) => {
    const error = await captureError(createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin }).listRoles(params));
    expect(error.status).toBe(400);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details[0]).toMatchObject({ field });
  });

  it('sin roles:read el backend mock responde 403 FORBIDDEN', async () => {
    const api = createMockRbacApi({ session: MOCK_SESSIONS.employee });
    expect((await captureError(api.listRoles())).code).toBe('FORBIDDEN');
    expect((await captureError(api.listPermissions())).status).toBe(403);
  });

  it('GET /permissions devuelve los permisos asignables del ámbito activo (§11.2)', async () => {
    const tenant = await createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin }).listPermissions();
    expect(new Set(tenant.items.map((permission) => permission.scope))).toEqual(new Set(['tenant', 'company', 'self']));
    expect(tenant.items.map((permission) => permission.key)).toContain('roles:read');

    const platform = await createMockRbacApi({ session: MOCK_SESSIONS.superadmin }).listPermissions();
    expect(platform.items.every((permission) => permission.scope === 'platform')).toBe(true);
    expect(platform.items.map((permission) => permission.key)).toEqual(
      expect.arrayContaining(['platform-roles:read', 'platform-permissions:read']),
    );
    expect(platform.items.map((permission) => permission.key)).not.toContain('roles:read');
  });

  it('en contexto platform las claves de tenant no bastan: roles:read → 403 (claves por ámbito)', async () => {
    // Sesión artificial: contexto de plataforma con los permisos de un admin de tenant.
    const session = { ...MOCK_SESSIONS.superadmin, roles: ['tenant_admin' as const] };
    const api = createMockRbacApi({ session });
    expect((await api.getEffectivePermissions()).permissions).toEqual(['roles:read', 'permissions:read', 'roles:update', 'roles:delete', 'roles:create']);
    expect((await captureError(api.listRoles())).code).toBe('FORBIDDEN');
    expect((await captureError(api.listPermissions())).code).toBe('FORBIDDEN');
  });

  it('en contexto tenant las claves platform-* no bastan → 403', async () => {
    const session = { ...MOCK_SESSIONS.tenantAdmin, roles: ['superadmin' as const] };
    const api = createMockRbacApi({ session });
    expect((await captureError(api.listRoles())).code).toBe('FORBIDDEN');
    expect((await captureError(api.listPermissions())).code).toBe('FORBIDDEN');
  });

  it('puede forzar un error del envelope con su folio', async () => {
    const api = createMockRbacApi({
      session: MOCK_SESSIONS.tenantAdmin,
      failures: { listRoles: { status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-503' } },
    });
    const error = await captureError(api.listRoles());
    expect(error).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-503' });
    expect(error.message).toBe(mockErrorMessage('SERVICE_UNAVAILABLE'));
  });

  describe('latencia', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('responde tras la latencia configurada', async () => {
      const promise = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, latencyMs: 300 }).getEffectivePermissions();
      await jest.advanceTimersByTimeAsync(300);
      await expect(promise).resolves.toMatchObject({ scope: 'tenant' });
    });

    it('respeta la cancelación con AbortSignal', async () => {
      const controller = new AbortController();
      const promise = createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, latencyMs: 300 }).listRoles(
        {},
        { signal: controller.signal },
      );
      controller.abort();
      await expect(promise).rejects.toMatchObject({ code: 'ABORTED', isClientError: true });
    });

    it('rechaza de inmediato si la señal ya estaba cancelada', async () => {
      const controller = new AbortController();
      controller.abort();
      await expect(
        createMockRbacApi({ session: MOCK_SESSIONS.tenantAdmin, latencyMs: 300 }).getEffectivePermissions({
          signal: controller.signal,
        }),
      ).rejects.toMatchObject({ code: 'ABORTED' });
    });
  });
});

describe('envelopes de error del módulo (§11.3)', () => {
  it.each(RBAC_ERROR_CODES)('%s tiene estado y mensaje seguro', (code) => {
    const envelope = buildRbacErrorEnvelope(code, 'req-rbac');
    expect(envelope.status).toBe(RBAC_ERROR_STATUS[code]);
    expect(envelope.error).toEqual({ code, message: mockErrorMessage(code), details: [], requestId: 'req-rbac' });
  });

  it('un código desconocido cae en un mensaje genérico', () => {
    expect(mockErrorMessage('ALGO_RARO')).toBe(mockErrorMessage('INTERNAL_ERROR'));
  });
});
