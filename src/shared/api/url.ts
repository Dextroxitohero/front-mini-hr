/** Prefijo de versión de todas las rutas de negocio (contracts/API.md §2). */
export const API_PREFIX = '/api/v1';

export type QueryPrimitive = string | number | boolean;
export type QueryValue = QueryPrimitive | readonly QueryPrimitive[] | null | undefined;
export type QueryParams = Readonly<Record<string, QueryValue>>;

/** Path rechazado por el cliente (absoluto, de otro origen, con traversal, etc.). */
export class UnsafeApiPathError extends Error {
  constructor(reason: string) {
    super(`Ruta de API rechazada: ${reason}`);
    this.name = 'UnsafeApiPathError';
  }
}

/**
 * Valida la URL base del Gateway: absoluta, http(s), sin credenciales, query ni fragmento.
 * Devuelve el origen y la ruta base sin barra final.
 */
export function normalizeGatewayBaseUrl(baseUrl: string): { origin: string; basePath: string } {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new UnsafeApiPathError('la URL base del Gateway no es absoluta');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UnsafeApiPathError('la URL base del Gateway debe ser http(s)');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new UnsafeApiPathError('la URL base del Gateway no admite credenciales, query ni fragmento');
  }
  return { origin: url.origin, basePath: url.pathname.replace(/\/+$/, '') };
}

// Caracteres de control, espacios y barra invertida (los navegadores la tratan como "/").
// eslint-disable-next-line no-control-regex
const FORBIDDEN_PATH_CHARS = /[\u0000- \u007f\\]/;
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;

/**
 * Valida un path relativo a `/api/v1`. Solo se aceptan rutas que empiezan con una única `/`,
 * sin esquema, sin `//`, sin `?`/`#` (usa `query`), sin segmentos `.`/`..` (también codificados)
 * y sin caracteres de control. Así el cliente nunca puede dirigirse a otro origen ni salirse del
 * prefijo versionado (p. ej. a `/health` o a `/webhooks/*`).
 */
export function assertSafeApiPath(path: string): void {
  if (typeof path !== 'string' || path.length === 0) {
    throw new UnsafeApiPathError('el path está vacío');
  }
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new UnsafeApiPathError('solo se admiten rutas relativas que empiecen con una "/"');
  }
  if (FORBIDDEN_PATH_CHARS.test(path)) {
    throw new UnsafeApiPathError('el path contiene caracteres no permitidos');
  }
  if (path.includes('?') || path.includes('#')) {
    throw new UnsafeApiPathError('usa la opción `query` en lugar de "?" o "#" en el path');
  }
  if (path.split('/').some((segment) => DOT_SEGMENT.test(segment))) {
    throw new UnsafeApiPathError('el path no puede contener segmentos "." o ".."');
  }
  if (path === API_PREFIX || path.startsWith(`${API_PREFIX}/`)) {
    throw new UnsafeApiPathError(`el path no debe incluir el prefijo ${API_PREFIX}; se agrega automáticamente`);
  }
}

function appendQuery(url: URL, query: QueryParams | undefined): void {
  if (!query) {
    return;
  }
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) {
      continue;
    }
    const values = Array.isArray(value) ? value : [value as QueryPrimitive];
    for (const item of values) {
      url.searchParams.append(key, String(item));
    }
  }
}

/**
 * Construye `<gateway>/api/v1<path>?<query>` y verifica que el resultado sigue en el origen del
 * Gateway y bajo el prefijo versionado (defensa en profundidad tras la normalización de `URL`).
 */
export function buildApiUrl(baseUrl: string, path: string, query?: QueryParams): string {
  assertSafeApiPath(path);
  const base = normalizeGatewayBaseUrl(baseUrl);
  const prefix = `${base.basePath}${API_PREFIX}`;
  const url = new URL(`${base.origin}${prefix}${path}`);
  if (url.origin !== base.origin || !url.pathname.startsWith(`${prefix}/`)) {
    throw new UnsafeApiPathError('la URL resultante sale del Gateway o del prefijo versionado');
  }
  appendQuery(url, query);
  return url.toString();
}
