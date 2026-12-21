/**
 * Fuente de datos de 05-rbac: `'mock'` (por defecto) o `'real'`.
 *
 * Mientras BE-05 no publique los endpoints de §11 (y ADR-004 no defina la sesión real), la app usa el
 * adaptador en memoria (`createMockRbacApi`). Para cambiar al Gateway real basta con poner `'real'`
 * aquí: `RbacApiProvider` construirá `createRestRbacApi(apiClient)`. Es una constante del módulo a
 * propósito (no una variable `VITE_*`): no es configuración por entorno ni contiene secretos.
 *
 * Solo aplica a builds de development/staging. En un build de production (`VITE_APP_ENV=production`)
 * el mock no está en el bundle (`context/mock-availability.ts`) y se usa siempre el adaptador REST.
 */
export type RbacDataSource = 'mock' | 'real';

export const RBAC_DATA_SOURCE: RbacDataSource = 'mock';

/** Latencia simulada del mock en la app (ms) para que el estado de carga sea visible. */
export const RBAC_MOCK_LATENCY_MS = 300;
