import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildPage, createFetchMock, mockJsonResponse, mockRawResponse } from '@/shared/api/testing';
import { createRestAuditApi } from '..';

/**
 * `csv-client.ts` no puede leer las opciones de `apiClient`: `src/shared/api` no las exporta. Estos tests fallan si las dos
 * configuraciones divergen. Al darle opciones a `apiClient` (ADR-004), dáselas también a `createCsvClient` en `createRestAuditApi`.
 */
describe('el cliente CSV y apiClient comparten configuración', () => {
  it('la petición solo se distingue en la ruta, Accept y el folio', async () => {
    const { fetch, calls } = createFetchMock(
      mockJsonResponse(buildPage([])),
      mockRawResponse('occurredAt\r\n', { headers: { 'Content-Type': 'text/csv' } }),
    );
    const original = globalThis.fetch;
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch;
    try {
      // Los clientes por defecto: los que usa la app.
      const api = createRestAuditApi();
      await api.listEvents();
      await api.exportEvents();
    } finally {
      globalThis.fetch = original;
    }
    const [list, csv] = calls.map(({ url, init, headers }) => ({
      url,
      init: { ...init, signal: null, headers: { ...headers, Accept: '', 'X-Request-Id': '' } },
    }));
    expect(csv!.url).toBe(`${list!.url}/export`);
    expect(csv!.init).toEqual(list!.init);
  });

  // Unas cabeceras de sesión que dependan de haber iniciado sesión no se verían en la petición de arriba.
  it('apiClient sigue creándose sin opciones propias', () => {
    const source = readFileSync(join(process.cwd(), 'src/shared/api/client.ts'), 'utf8');
    expect(source).toMatch(/^export const apiClient\b[^=]*= createApiClient\(\);$/m);
  });
});
