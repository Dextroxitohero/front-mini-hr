# 12-audit — Bitácora de auditoría (frontend)

Visor de la bitácora (FE-12-001) según `contracts/API.md` §13 (`propuesto`) y la spec de 12-audit. Solo lectura y exportación.

- **Rutas**: `/app/auditoria` y `/app/auditoria/:eventId` (tenant, `audit:read`); `/admin/auditoria` y `/admin/auditoria/:eventId`
  (plataforma, `platform-audit:read`). Son las mismas páginas: los enlaces entre ellas son relativos.
- **Falla cerrada** (`AuditReadGate`): sin el permiso confirmado, o si el ámbito o el tenant de la sesión no coinciden con los del
  contexto efectivo, no se monta nada ni se pide nada. Un `403` o un `401`, también a mitad de la paginación, borran de la caché
  todos los eventos; solo una respuesta correcta los devuelve.
- **Ámbito**: la sesión de tenant ve su tenant; la de plataforma, solo `tenantId: null`. No hay filtro por tenant (spec regla 6,
  DA-15). El cliente descarta además cualquier evento de otro ámbito.
- **Filtros en la URL**: `actorId`, `resourceType`, `resourceId`, `action`, `outcome`, `from` y `to`. Un valor no válido se ignora
  y se avisa cuál es. Se aplican juntos con «Aplicar filtros».
- **Fechas**: `from` y `to` son fechas civiles (`YYYY-MM-DD`), ambas incluidas, en la zona de la sesión (`useSessionTimeZone`). A la
  API van como el inicio del día `from` (inclusivo) y el inicio del día siguiente a `to` (exclusivo, §13.2). Sin fechas no se envían y el servidor aplica los últimos 30 días; con
  una sola, el cliente completa la otra (hasta hoy, o los 30 días que acaban en `to`). Máximo 366 días.
- **«Hoy»** (`useToday`) es la fecha actual en la zona de la sesión y cambia a medianoche, también con la página abierta: un «Desde» sin
  «Hasta» pasa a incluir el día nuevo y la lista se vuelve a pedir. Entre medias la consulta no cambia.
- **Historial de roles** (FE-12-002): con `resourceType` `role` o `role-assignment`, `RoleHistoryNav` alterna entre los dos, porque
  §13.2 admite uno por consulta. Se llega desde `/app/roles` y `/admin/roles`. Sesiones (D-2) y tarifas (D-13) no tienen UI todavía.
- **Exportación** (FE-12-005, `AuditExport`): «Exportar CSV» exige, además de la lectura, `audit:export` o `platform-audit:export`. Pide
  confirmación, porque cada exportación queda registrada, y usa los filtros aplicados. El CSV se descarga por `Blob` como
  `auditoria-<AAAA-MM-DD>.csv` (fecha en la zona de la sesión) y no entra en la caché. Un solo envío en curso, sin reintentos
  automáticos; si la vista se desmonta, se cancela, y sin conexión falla en el acto. Al terminar se recarga la lista, que ya incluye
  `audit-export.create`. Un `401` borra los eventos como en la lista; un `403` vuelve a pedir los permisos y deja el mensaje. El archivo
  lleva BOM UTF-8 (§13.2), que se repone al crear el `Blob` porque `response.text()` lo quita.
- **Cliente CSV** (`csv-client.ts`): adapta el cliente REST compartido, que solo admite JSON. No puede leer las opciones de `apiClient`
  (`src/shared/api` no las exporta), así que cuando ADR-004 defina las cabeceras de sesión hay que dárselas también a él.
  `csv-client-config.test.ts` falla si las dos configuraciones divergen.
- **Sin valores**: `parse.ts` copia solo los campos de §13.1; de cada cambio, `field` y `change`. Un `change` desconocido se
  muestra como «Otro cambio», sin el texto recibido.
- **Catálogo** (`components/labels.ts`, `api/types.ts`): una acción, un tipo de recurso o un resultado que no se conocen se muestran
  con su código. Al añadir acciones en el servidor, añádelas a `AUDIT_ACTIONS` para poder filtrarlas.
- **Mock**: por defecto hasta BE-12-006 (`AUDIT_DATA_SOURCE`); en production no está en el bundle y se usa REST. Sin persistencia
  (D-14) el servidor responde `503` y la vista lo indica.
