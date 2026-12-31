# `src/modules/notifications` — 07-notifications (frontend)

Centro de notificaciones, estado de los mensajes y cliente tipado (FE-07-001). Contrato: `contracts/API.md` §12 (**`propuesto`**).
La autorización de la UI es **solo UX**: el backend valida cada petición.

## Rutas

| Ruta | Requisito | Página |
|---|---|---|
| `/app/notificaciones` | `notifications:read` (salvo el enlace a «Mis preferencias») | `NotificationsPage` |
| `/app/notificaciones/historial` | `notifications:read` | `NotificationsHistoryPage`, marcador hasta FE-07-003 |
| `/app/notificaciones/preferencias`, `/me/notificaciones` | sesión del ámbito | `NotificationPreferencesPage`, marcador hasta FE-07-002 |

`NotificationsReadGate` cierra el acceso con los permisos pendientes, con error, sin el permiso o con otro tenant. «Mis preferencias»
tiene entrada propia en el menú porque quien no tiene `notifications:read` no ve «Notificaciones» y no llegaría a ellas.

**Pendiente en rbac:** el mock de permisos efectivos (`rbac/mocks/fixtures.ts`) aún no concede `notifications:read` ni
`notifications:retry`, así que en development y staging «Notificaciones» no aparece y la página responde «Acceso restringido».

## Cliente (`api/`)

- `NotificationsApi`: los 5 endpoints `/api/v1` de §12.2. Se obtiene con `useNotificationsApi()`.
- Las respuestas se validan (`parse.ts`) y solo se copian los campos del contrato. Forma inválida → `ApiError` `INVALID_RESPONSE`.
- `status`, `eventType` y `channel` admiten valores nuevos; `NotificationStatus` muestra «Desconocido».
- **`recipient`**: el cliente no enmascara. Solo acepta la forma de §12.1 (`isMaskedRecipient`: tres o más `*` en el nombre y en el
  dominio, con dos caracteres visibles como mucho a cada lado). Cualquier otro valor pasa a `null` antes de la caché, y la UI debe
  mostrarlo como no disponible. No se rechaza la respuesta entera para que un registro no deje sin historial al tenant.
- `retryable` se ignora si el estado no es `failed`. Una preferencia crítica con `allowed: false` invalida la respuesta.

## Mocks

`NOTIFICATIONS_DATA_SOURCE` (`api/data-source.ts`) vale `'mock'` hasta BE-07. `context/mock-availability.ts` es la única vía al mock y
vale `null` en un build de production. Comprobación, tras compilar con `VITE_APP_ENV=production`:
`grep -rE "mock-notification|mock-other-tenant" dist/` sin coincidencias (en staging sí las hay).
