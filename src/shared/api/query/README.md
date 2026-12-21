# `src/shared/api/query` — TanStack Query (FE-01-005)

`@tanstack/react-query` 5 sobre el cliente REST de FE-01-007. El estado remoto vive aquí; Zustand
(`@/shared/state`) solo guarda estado de UI local (FE-01-006).

## QueryClient

`createQueryClient(options)` crea un cliente nuevo (no hay singleton). La app lo monta en
`src/app/providers` (`AppProviders` → `QueryProvider`); cada prueba usa `createTestQueryClient()`.

| Default | Valor | Motivo |
|---|---|---|
| `staleTime` | 30 s | Evita refetch en cada montaje; datos de HR cambian poco en segundos. |
| `gcTime` | 5 min | Caché de queries sin observadores. |
| `refetchOnWindowFocus` / `refetchOnReconnect` / `refetchOnMount` | `true` | Revalida solo datos *stale*. |
| `retry` (queries) | `shouldRetryQuery` | Ver tabla de reintentos. |
| `retry` (mutaciones) | `false` | Escrituras no idempotentes hasta `Idempotency-Key` (§4). |

### Reintentos (`retry.ts`)

| Error | ¿Reintenta? | Retraso |
|---|---|---|
| `NETWORK_ERROR`, `TIMEOUT` | sí, hasta 3 | 1 s, 2 s, 4 s (máx. 10 s) |
| 502 / 503 / 504 | sí, hasta 3 | `Retry-After` si viene; si no, backoff |
| 429 | sí, hasta 3 | `Retry-After` si viene; si no, backoff |
| `Retry-After` > 30 s | no | el error llega a la UI |
| 4xx restantes, 500, `ABORTED`, `INVALID_RESPONSE`, no-`ApiError` | no | — |

Espera acumulada máxima de una query antes de mostrar el error: ~7 s con backoff, y hasta ~90 s si el
servidor manda `Retry-After: 30` en los 3 reintentos (se respeta la cabecera; la UI sigue en loading).
Si una pantalla necesita fallar antes, pasa `retry`/`retryDelay` propios en esa query.

## Errores globales

`QueryCache`/`MutationCache.onError` normalizan con `toApiError` (no-`ApiError` → `INTERNAL_ERROR`
genérico con folio de cliente) y:

- 401 / `UNAUTHENTICATED` → `onUnauthenticated(error, source)` (punto de extensión; ADR-004 pendiente,
  la app no lo conecta aún). Sin toast.
- Toasts (`notify.error`, con folio `requestId`): mutaciones por defecto (`meta.errorToast` cambia el
  título, `false` lo desactiva); queries solo con `meta.errorToast`. Nunca para `ABORTED`.
- `onError(error, source)` opcional para observabilidad.

En pantalla usa `toApiError(query.error)` con `ErrorState` (`description={error.message}`,
`requestId={error.requestId}`). `query.error` no está tipado como `ApiError` a propósito: un `queryFn`
puede lanzar otra cosa.

## Helpers

- `createQueryKeys('users')` → `all`, `lists()`, `list(params)`, `details()`, `detail(id)`.
- `cursorQueryOptions({ queryKey, fetchPage, limit })` para `useInfiniteQuery` (§6) + `flattenPages`.
- Aislamiento por sesión: `SessionScopedQueryProvider` monta un `QueryClient` nuevo por identidad
  (usuario + tenant + ámbito) con `key`, en el mismo render del cambio de sesión. Los `useQuery` montados
  se re-suscriben y vuelven a pedir; el cliente anterior cancela sus queries en vuelo y se vacía. El
  estado local de React bajo el provider se reinicia al cambiar de identidad (la URL se conserva).

## Pruebas

`@/shared/api/query/testing`: `createTestQueryClient`, `createQueryWrapper`, `renderWithQueryClient`,
`renderHookWithQueryClient`, `createTestApi` (cliente REST + `createFetchMock` de FE-01-007).
