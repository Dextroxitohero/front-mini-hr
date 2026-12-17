import { MOCK_SESSIONS, evaluateAccess, homePathFor, safeRedirectPath } from '@/shared/auth';

describe('evaluateAccess', () => {
  it('sin sesión siempre es unauthenticated', () => {
    expect(evaluateAccess(null)).toBe('unauthenticated');
    expect(evaluateAccess(null, { scopes: ['platform'] })).toBe('unauthenticated');
  });

  it('sin requisitos basta con tener sesión', () => {
    expect(evaluateAccess(MOCK_SESSIONS.employee)).toBe('allowed');
  });

  it('niega un ámbito distinto (empleado intentando entrar a plataforma)', () => {
    expect(evaluateAccess(MOCK_SESSIONS.employee, { scopes: ['platform'] })).toBe('forbidden');
    expect(evaluateAccess(MOCK_SESSIONS.tenantAdmin, { scopes: ['platform'] })).toBe('forbidden');
  });

  it('exige al menos uno de los roles', () => {
    const requirement = { scopes: ['tenant'] as const, anyRole: ['tenant_admin'] as const };
    expect(evaluateAccess(MOCK_SESSIONS.tenantAdmin, requirement)).toBe('allowed');
    expect(evaluateAccess({ ...MOCK_SESSIONS.tenantAdmin, roles: ['employee'] }, requirement)).toBe('forbidden');
  });

  it('SuperAdmin no obtiene acceso de tenant solo por ser SuperAdmin', () => {
    expect(evaluateAccess(MOCK_SESSIONS.superadmin, { scopes: ['tenant'] })).toBe('forbidden');
  });
});

describe('homePathFor', () => {
  it('lleva a cada ámbito a su inicio', () => {
    expect(homePathFor(MOCK_SESSIONS.superadmin)).toBe('/admin');
    expect(homePathFor(MOCK_SESSIONS.tenantAdmin)).toBe('/app');
    expect(homePathFor(MOCK_SESSIONS.employee)).toBe('/me');
  });
});

describe('safeRedirectPath', () => {
  it.each([
    ['/app/empleados', '/app/empleados'],
    ['/app?tab=1#x', '/app?tab=1#x'],
    ['/me/../admin', '/admin'],
  ])('acepta la ruta interna %s', (input, expected) => {
    expect(safeRedirectPath(input, '/')).toBe(expected);
  });

  it.each([
    'https://evil.example.com',
    '//evil.example.com',
    '/\\evil.example.com',
    'javascript:alert(1)',
    'app',
    '',
    '/app\n/evil',
    undefined,
    42,
  ])('rechaza %p', (input) => {
    expect(safeRedirectPath(input, '/fallback')).toBe('/fallback');
  });
});
