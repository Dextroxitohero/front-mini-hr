import { PublicConfigError, parsePublicEnv } from '@/shared/config';

const valid = { VITE_APP_ENV: 'staging', VITE_API_BASE_URL: 'https://gateway.example.com/' };

function issuesOf(env: Record<string, unknown>): readonly string[] {
  try {
    parsePublicEnv(env);
  } catch (error) {
    if (error instanceof PublicConfigError) {
      return error.issues;
    }
    throw error;
  }
  throw new Error('se esperaba PublicConfigError');
}

describe('parsePublicEnv', () => {
  it('normaliza una configuración válida (sin barra final y con origen separado)', () => {
    expect(parsePublicEnv(valid)).toEqual({
      appEnv: 'staging',
      apiBaseUrl: 'https://gateway.example.com',
      apiOrigin: 'https://gateway.example.com',
    });
  });

  it('conserva una ruta base', () => {
    expect(parsePublicEnv({ ...valid, VITE_API_BASE_URL: 'https://example.com/gw//' }).apiBaseUrl).toBe(
      'https://example.com/gw',
    );
  });

  it('permite http solo en localhost fuera de production', () => {
    expect(parsePublicEnv({ VITE_APP_ENV: 'development', VITE_API_BASE_URL: 'http://localhost:3000' }).apiOrigin).toBe(
      'http://localhost:3000',
    );
    expect(issuesOf({ VITE_APP_ENV: 'development', VITE_API_BASE_URL: 'http://gateway.example.com' })).toContain(
      'VITE_API_BASE_URL debe usar https (http solo se permite para localhost)',
    );
    expect(issuesOf({ VITE_APP_ENV: 'production', VITE_API_BASE_URL: 'http://localhost:3000' })).toContain(
      'VITE_API_BASE_URL no puede apuntar a localhost en production',
    );
  });

  it('falla cerrado si faltan las variables obligatorias, listando todos los problemas', () => {
    expect(issuesOf({})).toEqual(['VITE_APP_ENV es obligatoria', 'VITE_API_BASE_URL es obligatoria']);
    expect(issuesOf({ VITE_APP_ENV: '  ', VITE_API_BASE_URL: '' })).toHaveLength(2);
  });

  it.each([
    ['ambiente desconocido', { ...valid, VITE_APP_ENV: 'qa' }],
    ['URL relativa', { ...valid, VITE_API_BASE_URL: '/api' }],
    ['credenciales en la URL', { ...valid, VITE_API_BASE_URL: 'https://user:pass@example.com' }],
    ['query string', { ...valid, VITE_API_BASE_URL: 'https://example.com?key=1' }],
    ['protocolo no http', { ...valid, VITE_API_BASE_URL: 'javascript:alert(1)' }],
  ])('rechaza %s', (_label, env) => {
    expect(() => parsePublicEnv(env)).toThrow(PublicConfigError);
  });

  it.each(['VITE_STRIPE_SECRET', 'VITE_API_KEY', 'VITE_AUTH_TOKEN', 'VITE_DB_PASSWORD'])(
    'aborta si existe una variable pública con nombre de secreto (%s)',
    (name) => {
      expect(issuesOf({ ...valid, [name]: 'x' })[0]).toMatch(`${name} parece un secreto`);
    },
  );

  it('ignora variables no públicas del entorno', () => {
    expect(() => parsePublicEnv({ ...valid, DB_PASSWORD: 'x', MODE: 'production' })).not.toThrow();
  });
});
