/**
 * Variables públicas del frontend (VITE_*). Todo lo que lleva ese prefijo se incrusta en el
 * bundle y cualquiera lo puede leer: aquí nunca van secretos, tokens ni credenciales.
 * La validación es fail-closed: si algo falta o es inválido, la app no arranca (spec §3.4).
 */

export const APP_ENVIRONMENTS = ['development', 'staging', 'production'] as const;
export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

export interface PublicConfig {
  appEnv: AppEnvironment;
  /** Origen + ruta base del Gateway, sin barra final (p. ej. "https://gateway.example.com"). */
  apiBaseUrl: string;
  /** Solo el origen del Gateway, para la directiva connect-src de la CSP. */
  apiOrigin: string;
}

/** Nombres que sugieren un secreto. Si aparece una VITE_* así, se aborta para no publicarla. */
const SECRET_NAME_PATTERN = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API_?KEY|ACCESS_?KEY)/i;
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export class PublicConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Configuración pública inválida:\n- ${issues.join('\n- ')}`);
    this.name = 'PublicConfigError';
    this.issues = issues;
  }
}

function readString(env: Record<string, unknown>, name: string): string | undefined {
  const value = env[name];
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isAppEnvironment(value: string): value is AppEnvironment {
  return (APP_ENVIRONMENTS as readonly string[]).includes(value);
}

/** Valida y normaliza las variables públicas. Lanza PublicConfigError con todos los problemas. */
export function parsePublicEnv(env: Record<string, unknown>): PublicConfig {
  const issues: string[] = [];

  for (const name of Object.keys(env)) {
    if (name.startsWith('VITE_') && SECRET_NAME_PATTERN.test(name)) {
      issues.push(`${name} parece un secreto; las variables VITE_* son públicas y no deben contenerlos`);
    }
  }

  const rawAppEnv = readString(env, 'VITE_APP_ENV');
  let appEnv: AppEnvironment | undefined;
  if (!rawAppEnv) {
    issues.push('VITE_APP_ENV es obligatoria');
  } else if (!isAppEnvironment(rawAppEnv)) {
    issues.push(`VITE_APP_ENV debe ser uno de: ${APP_ENVIRONMENTS.join(', ')}`);
  } else {
    appEnv = rawAppEnv;
  }

  const rawApiBaseUrl = readString(env, 'VITE_API_BASE_URL');
  let apiUrl: URL | undefined;
  if (!rawApiBaseUrl) {
    issues.push('VITE_API_BASE_URL es obligatoria');
  } else {
    try {
      apiUrl = new URL(rawApiBaseUrl);
    } catch {
      issues.push('VITE_API_BASE_URL no es una URL absoluta válida');
    }
  }

  if (apiUrl) {
    const isLocal = LOCAL_HOSTNAMES.has(apiUrl.hostname);
    if (apiUrl.protocol !== 'https:' && !(apiUrl.protocol === 'http:' && isLocal)) {
      issues.push('VITE_API_BASE_URL debe usar https (http solo se permite para localhost)');
    }
    if (appEnv === 'production' && isLocal) {
      issues.push('VITE_API_BASE_URL no puede apuntar a localhost en production');
    }
    if (apiUrl.username || apiUrl.password) {
      issues.push('VITE_API_BASE_URL no debe incluir usuario ni contraseña');
    }
    if (apiUrl.search || apiUrl.hash) {
      issues.push('VITE_API_BASE_URL no debe incluir query string ni fragmento');
    }
  }

  if (issues.length > 0 || !appEnv || !apiUrl) {
    throw new PublicConfigError(issues);
  }

  const path = apiUrl.pathname.replace(/\/+$/, '');
  return {
    appEnv,
    apiBaseUrl: `${apiUrl.origin}${path}`,
    apiOrigin: apiUrl.origin,
  };
}
