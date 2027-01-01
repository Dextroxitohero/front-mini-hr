/**
 * Fuente de datos de 12-audit: `'mock'` hasta que BE-12-006 publique los endpoints de §13; después, `'real'`. Mismo criterio que
 * `notifications/api/data-source.ts`. En un build de production el mock no está en el bundle y se usa siempre REST.
 */
export type AuditDataSource = 'mock' | 'real';

export const AUDIT_DATA_SOURCE: AuditDataSource = 'mock';

/** Latencia simulada del mock en la app (ms). */
export const AUDIT_MOCK_LATENCY_MS = 300;
