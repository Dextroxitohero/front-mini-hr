# `src/shared/api` — cliente REST del Gateway (FE-01-007)

Cliente `fetch` nativo y tipado que **solo** habla con el Gateway (`contracts/API.md` §1, ADR-002).

```ts
import { apiClient, isApiError } from '@/shared/api';

const { data, requestId } = await apiClient.getPage<User>('/users', { limit: 20 }, { signal });
```

## Reglas

- **Base URL**: `getPublicConfig().apiBaseUrl` (FE-01-010) + `/api/v1` (§2). No se lee `import.meta.env` aquí.
- **Paths**: solo relativos (`/users/123`). Se rechazan con `UnsafeApiPathError`: URLs absolutas, `//host`,
  `\`, segmentos `.`/`..` (también `%2e`), `?`/`#` (usa `query`), caracteres de control y paths que ya
  incluyan `/api/v1`. Además se verifica que la URL final siga en el origen del Gateway y bajo `/api/v1`.
- **Cabeceras**: `Accept: application/json` siempre; `Content-Type: application/json; charset=utf-8` solo si
  hay cuerpo; `X-Request-Id` generado por petición (`crypto.randomUUID`). Las cabeceras extra (sesión o
  llamador) no pueden sobrescribir estas tres.
- **`credentials: 'same-origin'`** por defecto y **`redirect: 'error'`** (la API no redirige). Sin cabeceras
  de auth por defecto: `getSessionHeaders` es un hook opcional sin implementación hasta ADR-004.
- **Timeout** por defecto 30 s (`timeoutMs`, `0` lo desactiva). Soporta `AbortSignal`.
- Se ignoran campos desconocidos en respuestas. No hay validación de esquema en runtime de los recursos
  (`T` es una aserción); solo se valida la forma del envelope de error y de las listas paginadas.

## Errores (`ApiError`)

| Situación | `code` | `status` | `isClientError` | `conformant` |
|---|---|---|---|---|
| 4xx/5xx con envelope §5 | el del cuerpo (incl. códigos de módulo) | HTTP | `false` | `true` |
| 4xx/5xx sin envelope (HTML, vacío, JSON inválido) | derivado del status (502 → `UPSTREAM_ERROR`, otro 5xx → `INTERNAL_ERROR`, …) | HTTP | `false` | `false` |
| Red caída / CORS / redirección | `NETWORK_ERROR` | `0` | `true` | `true` |
| Timeout del cliente | `TIMEOUT` | `0` | `true` | `true` |
| Cancelación del llamador | `ABORTED` | `0` | `true` | `true` |
| 2xx con cuerpo no JSON / lista sin forma `items`+`page` | `INVALID_RESPONSE` | HTTP | `true` | `true` |

`NETWORK_ERROR`, `TIMEOUT`, `ABORTED` e `INVALID_RESPONSE` son **códigos del cliente**: el servidor nunca
los envía y no forman parte de §5. En errores no conformes, `message` es un texto genérico seguro: el cuerpo
crudo nunca se expone. `retryAfterSeconds` se rellena si viene `Retry-After` (429/503).

`requestId` (folio para `ErrorState`/`DataTable`): cuerpo → cabecera `X-Request-Id` → id enviado por el
cliente (`requestIdSource` indica cuál). El Gateway adopta el id del cliente si es válido (§4).

## Tipos del contrato y OpenAPI

`contract/types.ts` está escrito a mano desde `contracts/API.md` v0. Cuando BE-01-005 publique endpoints de
negocio en `/api/v1/openapi.json` y se cierre **D-API-5**, se generarán tipos en `contract/generated/**` y
`contract/index.ts` re-exportará los mismos nombres. Esta tarea no añade dependencias de generación.

## Pruebas

`@/shared/api/testing`: `createFetchMock`, `mockJsonResponse`, `mockErrorResponse`, `mockRawResponse`,
`mockNoContentResponse`, `buildErrorEnvelope`, `buildPage`. Úsalos con `createApiClient({ fetch, baseUrl })`.
