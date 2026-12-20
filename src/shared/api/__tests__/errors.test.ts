import { BASE_API_ERROR_CODES, CLIENT_ERROR_CODES, ApiError, isApiError } from '@/shared/api';
import { fallbackCodeForStatus, parseErrorEnvelope, parseRetryAfter, safeMessageFor } from '@/shared/api/errors';
import { generateRequestId, isValidRequestId } from '@/shared/api/request-id';

describe('contrato §5', () => {
  it('declara los 13 códigos base y ninguno coincide con los códigos de cliente', () => {
    expect(BASE_API_ERROR_CODES).toHaveLength(13);
    for (const code of CLIENT_ERROR_CODES) {
      expect(BASE_API_ERROR_CODES as readonly string[]).not.toContain(code);
    }
  });

  it('tiene un mensaje seguro para cada código base y de cliente; desconocido → genérico', () => {
    for (const code of [...BASE_API_ERROR_CODES, ...CLIENT_ERROR_CODES]) {
      expect(safeMessageFor(code)).toEqual(expect.any(String));
    }
    expect(safeMessageFor('TENANT_SUSPENDED')).toBe(safeMessageFor('INTERNAL_ERROR'));
  });
});

describe('fallbackCodeForStatus', () => {
  it.each([
    [400, 'BAD_REQUEST'],
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [405, 'BAD_REQUEST'],
    [409, 'CONFLICT'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [415, 'UNSUPPORTED_MEDIA_TYPE'],
    [422, 'BUSINESS_RULE_VIOLATION'],
    [429, 'RATE_LIMITED'],
    [500, 'INTERNAL_ERROR'],
    [501, 'INTERNAL_ERROR'],
    [502, 'UPSTREAM_ERROR'],
    [503, 'SERVICE_UNAVAILABLE'],
    [504, 'UPSTREAM_ERROR'],
  ])('%i → %s', (status, code) => {
    expect(fallbackCodeForStatus(status)).toBe(code);
  });
});

describe('parseRetryAfter', () => {
  const now = Date.parse('2026-12-20T12:00:00.000Z');
  it('interpreta segundos, fechas HTTP y valores inválidos', () => {
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter(' 0 ')).toBe(0);
    expect(parseRetryAfter('120')).toBe(120);
    expect(parseRetryAfter('Sun, 20 Dec 2026 12:01:00 GMT', now)).toBe(60);
    expect(parseRetryAfter('Sun, 20 Dec 2026 11:00:00 GMT', now)).toBe(0);
    expect(parseRetryAfter('-5')).toBeUndefined();
    expect(parseRetryAfter('pronto')).toBeUndefined();
  });
});

describe('parseErrorEnvelope', () => {
  it('ignora campos desconocidos y descarta requestId con formato inválido', () => {
    expect(
      parseErrorEnvelope({ error: { code: 'CONFLICT', message: 'm', requestId: 'a b', extra: 1 }, other: true }),
    ).toEqual({ code: 'CONFLICT', message: 'm', details: [] });
  });

  it.each([undefined, null, 'x', [], { error: null }, { error: { message: 'm' } }, { error: { code: 'X' } }])(
    'devuelve undefined para %j',
    (body) => {
      expect(parseErrorEnvelope(body)).toBeUndefined();
    },
  );
});

describe('ApiError', () => {
  it('es un Error identificable con valores por defecto', () => {
    const error = new ApiError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'm',
      requestId: 'r',
      requestIdSource: 'header',
      clientRequestId: 'c',
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ApiError');
    expect(error.details).toEqual([]);
    expect(error.isClientError).toBe(false);
    expect(error.conformant).toBe(true);
    expect(error.cause).toBeUndefined();
    expect(isApiError(error)).toBe(true);
    expect(isApiError(new Error('x'))).toBe(false);
  });
});

describe('X-Request-Id', () => {
  const originalCrypto = globalThis.crypto;
  afterEach(() => {
    Object.defineProperty(globalThis, 'crypto', { value: originalCrypto, configurable: true });
  });

  it('valida el formato §4', () => {
    expect(isValidRequestId('abc-123_.X')).toBe(true);
    expect(isValidRequestId('a'.repeat(128))).toBe(true);
    expect(isValidRequestId('a'.repeat(129))).toBe(false);
    expect(isValidRequestId('')).toBe(false);
    expect(isValidRequestId('a b')).toBe(false);
    expect(isValidRequestId(42)).toBe(false);
  });

  it('usa crypto.randomUUID cuando existe', () => {
    Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'uuid-from-crypto' }, configurable: true });
    expect(generateRequestId()).toBe('uuid-from-crypto');
  });

  it.each([
    ['getRandomValues', { getRandomValues: (b: Uint8Array) => b.fill(0xab) }],
    ['Math.random', undefined],
  ])('sin randomUUID cae a %s y produce un UUID v4 válido', (_name, value) => {
    Object.defineProperty(globalThis, 'crypto', { value, configurable: true });
    const id = generateRequestId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(isValidRequestId(id)).toBe(true);
  });
});
