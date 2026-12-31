# `src/modules/notifications` — 07-notifications (frontend)

Centro de notificaciones, estado de los mensajes y cliente tipado (FE-07-001). Contrato: `contracts/API.md` §12 (**`propuesto`**).
La autorización de la UI es **solo UX**: el backend valida cada petición.

## Rutas

| Ruta | Requisito | Página |
|---|---|---|
| `/app/notificaciones` | `notifications:read` (salvo el enlace a «Mis preferencias») | `NotificationsPage` |
| `/app/notificaciones/historial` | `notifications:read` | `NotificationsHistoryPage` |
| `/app/notificaciones/historial/:messageId` | `notifications:read` | `NotificationMessagePage` |
| `/app/notificaciones/preferencias`, `/me/notificaciones` | sesión del ámbito | `NotificationPreferencesPage` |

`NotificationsReadGate` cierra el acceso con los permisos pendientes, con error, sin el permiso o con otro tenant. «Mis preferencias»
tiene entrada propia en el menú porque quien no tiene `notifications:read` no ve «Notificaciones» y no llegaría a ellas.

En el mock de permisos efectivos (`rbac/mocks/fixtures.ts`) solo el administrador de tenant tiene `notifications:read` y
`notifications:retry`.

## Historial (FE-07-003)

- **Filtros** en la URL con los nombres de §12.2 (`status`, `channel`, `eventType`). Un valor desconocido se ignora y no llega al
  servidor. Canal y tipo están cerrados al catálogo de §12.1, a propósito: un valor nuevo exige cambio de contrato y actualizar
  las constantes de `api/types.ts`; mientras tanto sus mensajes se ven en la lista, pero no se pueden filtrar. El detalle conserva la query string para volver a la misma lista.
- **Lista** por cursor con «Cargar más», con el patrón de `rbac/pages/AuditEventsTable` (foco, anuncio, reintento).
- **Pérdida de acceso**: un `403` o un `401`, en la lista o en el detalle, borra de la caché todos los mensajes (otros filtros y
  detalles incluidos) y el anuncio (`hooks/message-cache.ts`). Solo una respuesta correcta los devuelve.
- **Pérdida de `notifications:read`** o cambio de identidad: `NotificationsReadGate` elimina de la caché los mensajes que ya no se
  pueden leer. Si ocurre con otra sección abierta, se eliminan al volver a esta o al caducar (5 min sin uso).
- **Detalle**: lista cerrada de campos de §12.1. Un `404` es «No encontrado», sin distinguir la causa, y borra ese mensaje de la caché.
- **Fechas** en la zona de `useSessionTimeZone` (D-10), que la vista indica.

### Filtros rápidos (FE-07-004)

Escriben `status` en la URL, así que se combinan con canal y tipo, y «Estado» muestra el mismo valor. §12.2 solo admite un `status`
por llamada y no filtra por `retryable`; lo que falta se filtra en cliente (`hooks/message-filters.ts`):

| Filtro | URL | Petición | En cliente |
|---|---|---|---|
| Pendientes | `status=queued` | `status=queued` | — |
| Enviados | `status=sent-delivered` | sin `status` | `sent` o `delivered` |
| Fallidos | `status=failed` | `status=failed` | — |
| Reintentables | `status=failed-retryable` | `status=failed` | `retryable: true` |

`sent-delivered` y `failed-retryable` son valores de la UI y nunca se envían. **Límite:** en esos dos, una página del servidor puede
aportar pocas filas o ninguna aunque haya más mensajes; la vista lo dice y ofrece «Cargar más». Se quita si §12.2 admite varios
estados y `retryable`.

### Reintentar (FE-07-004)

Solo en el detalle, donde se ve el mensaje completo antes de confirmar. La acción existe solo con `failed`, `retryable` y
`notifications:retry`. `hooks/useRetryNotificationMessage.ts` describe el efecto de cada respuesta en la caché. Un `403` niega el
reintento, no la lectura: el mensaje sigue visible, la acción desaparece y se vuelven a pedir los permisos efectivos.

## Mis preferencias (FE-07-002)

- **Críticos**: los marca el servidor con `critical`. Se ven activados y deshabilitados, con el motivo en texto asociado, y
  `changedPreferences` los excluye del `PUT`.
- **Guardar** envía solo las combinaciones que difieren de lo guardado. La respuesta sustituye a la caché, así que debe traer todas
  las combinaciones, como el `GET`. Tras un error los cambios se conservan y, salvo `401` o `403`, se vuelve a pedir la lista.
  Si la persona salió de la página durante el guardado, el fallo se anuncia con un toast, salvo que la identidad haya cambiado.
- **Identidad**: la key de caché termina en la identidad de sesión; al cambiar se eliminan las preferencias, los cambios sin guardar y
  el error de la anterior. Un `401` al leer también las borra de la caché.

## Cliente (`api/`)

- `NotificationsApi`: los 5 endpoints `/api/v1` de §12.2. Se obtiene con `useNotificationsApi()`.
- Las respuestas se validan (`parse.ts`) y solo se copian los campos del contrato. Forma inválida → `ApiError` `INVALID_RESPONSE`.
- `status`, `eventType` y `channel` admiten valores nuevos; `NotificationStatus` muestra «Desconocido».
- **`recipient`**: el cliente no enmascara. Solo acepta el formato de §12.1, `<1 carácter>***@<1 carácter>***.<última etiqueta>`
  (`isMaskedRecipient`): `juan@mail.empresa.com` llega como `j***@m***.com` y `ana@empresa.com.mx` como `a***@e***.mx`. Cualquier otro texto pasa a `null` antes de la caché, igual que el `null` que envía el servidor si no puede
  enmascarar; la UI debe mostrarlo como no disponible. No se rechaza la respuesta entera para que un registro no deje sin historial al tenant.
- `retryable` se ignora si el estado no es `failed`. Una preferencia crítica con `allowed: false` invalida la respuesta.

## Mocks

`NOTIFICATIONS_DATA_SOURCE` (`api/data-source.ts`) vale `'mock'` hasta BE-07. `context/mock-availability.ts` es la única vía al mock y
vale `null` en un build de production. Comprobación, tras compilar con `VITE_APP_ENV=production`:
`grep -rE "mock-notification|mock-other-tenant" dist/` sin coincidencias (en staging sí las hay).
