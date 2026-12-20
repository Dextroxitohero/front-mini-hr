/**
 * Tipos del contrato REST v1 escritos a mano desde `checador/contracts/API.md` v0 (X-P0-01).
 *
 * SUSTITUCIÓN POR TIPOS GENERADOS: cuando el OpenAPI de BE-01-005 (`/api/v1/openapi.json`) publique
 * endpoints de negocio y se resuelva D-API-5 (dónde vive el OpenAPI fuente de verdad), estos tipos
 * se reemplazarán por los generados en `src/shared/api/contract/generated/**`, re-exportando los
 * mismos nombres desde `./index.ts` para no romper importaciones. Mientras tanto, ante cualquier
 * discrepancia prevalece `contracts/API.md` (§2). Ver `src/shared/api/README.md`.
 */

// ---------------------------------------------------------------------------------------------
// §5 Envelope de error normalizado
// ---------------------------------------------------------------------------------------------

/** Los 13 códigos base de v1 (§5). */
export const BASE_API_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'BUSINESS_RULE_VIOLATION',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'UPSTREAM_ERROR',
  'SERVICE_UNAVAILABLE',
] as const;

export type BaseApiErrorCode = (typeof BASE_API_ERROR_CODES)[number];

/**
 * Código de error del servidor. Los módulos pueden añadir códigos propios (p. ej. `TENANT_SUSPENDED`)
 * como cambio compatible (§2, §5), así que se acepta cualquier string sin perder el autocompletado
 * de los códigos base.
 */
export type ApiErrorCode = BaseApiErrorCode | (string & {});

/** Detalle estructurado de un error (p. ej. `{ field: 'email', issue: 'invalid_format' }`). */
export interface ErrorDetail {
  field?: string;
  issue?: string;
  /** Campos adicionales definidos por cada módulo; el cliente ignora los que no conoce. */
  [key: string]: unknown;
}

export interface ApiErrorBody {
  code: ApiErrorCode;
  /** Texto seguro para mostrar. La lógica del cliente decide con `code`, nunca con `message`. */
  message: string;
  details?: ErrorDetail[];
  /** Igual a la cabecera `X-Request-Id` de la respuesta. */
  requestId: string;
}

/** Cuerpo de toda respuesta 4xx/5xx (salvo `GET /ready` 503, §8). */
export interface ApiErrorEnvelope {
  error: ApiErrorBody;
}

// ---------------------------------------------------------------------------------------------
// §6 Paginación por cursor
// ---------------------------------------------------------------------------------------------

export const PAGINATION_DEFAULT_LIMIT = 20;
export const PAGINATION_MAX_LIMIT = 100;

export interface PageInfo {
  limit: number;
  /** Cursor opaco: el cliente no lo decodifica ni lo construye. `null` cuando `hasMore` es false. */
  nextCursor: string | null;
  hasMore: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  page: PageInfo;
}

/**
 * Campo de ordenamiento: `campo` (asc) o `-campo` (desc). Los campos permitidos los define cada
 * endpoint; pásale la unión de literales permitidos (`SortParam<'createdAt' | 'name'>`).
 */
export type SortParam<Field extends string = string> = Field | `-${Field}`;

export interface PaginationParams<SortField extends string = string> {
  /** Entero 1..100 (default del servidor 20). Fuera de rango → 400 VALIDATION_FAILED. */
  limit?: number;
  /** `nextCursor` de la página anterior, tal cual. */
  cursor?: string;
  sort?: SortParam<SortField>;
}

// ---------------------------------------------------------------------------------------------
// §7 Fechas, horas y zonas horarias (alias de string; el formato lo garantiza el servidor)
// ---------------------------------------------------------------------------------------------

/** Instante ISO-8601 en UTC con sufijo `Z` y milisegundos: `"2026-12-16T18:30:00.000Z"`. */
export type IsoInstant = string;
/** Fecha civil sin zona: `"YYYY-MM-DD"`. */
export type CivilDate = string;
/** Hora civil sin zona: `"HH:mm"` o `"HH:mm:ss"`. */
export type CivilTime = string;
/** Identificador de zona IANA (`"America/Mexico_City"`). Nunca offsets ni abreviaturas. */
export type IanaTimeZone = string;

// ---------------------------------------------------------------------------------------------
// §3 Convenciones generales
// ---------------------------------------------------------------------------------------------

/** Identificador opaco (formato bloqueado por ADR-005 / D-API-7). No interpretes su estructura. */
export type OpaqueId = string;

// Importes monetarios (§3): enteros en centavos + moneda ISO-4217. El contrato no fija los nombres
// de campo; cada módulo los definirá en su endpoint, así que aquí no se tipa un objeto genérico.
