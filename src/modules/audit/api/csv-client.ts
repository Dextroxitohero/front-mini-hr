import { createApiClient, type ApiClient, type ApiClientOptions, type FetchLike } from '@/shared/api';

/**
 * Cliente REST para respuestas `text/csv`. El compartido solo admite JSON en las respuestas correctas: aquí el texto se le entrega
 * como una cadena JSON, y así se conservan su URL, su folio, su timeout y sus errores (§5). Una respuesta correcta que no sea
 * `text/csv` acaba en `INVALID_RESPONSE`.
 *
 * `apiClient` no exporta su configuración, y hoy usa la de por defecto, igual que este. Si ADR-004 le da opciones (cabeceras de
 * sesión, credenciales), este cliente necesita las mismas: `csv-client-config.test.ts` falla si dejan de coincidir.
 */
export function createCsvClient(options: ApiClientOptions = {}): ApiClient {
  const send: FetchLike = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  return createApiClient({
    ...options,
    fetch: async (input, init) => {
      const headers = { ...(init.headers as Record<string, string>), Accept: 'text/csv, application/json' };
      const response = await send(input, { ...init, headers });
      if (response.status >= 400) {
        return response;
      }
      const mediaType = response.headers.get('Content-Type')?.split(';')[0]!.trim().toLowerCase();
      const contentType = mediaType === 'text/csv' ? 'application/json' : null;
      return {
        status: response.status,
        headers: { get: (name) => (name === 'Content-Type' ? contentType : response.headers.get(name)) },
        text: async () => JSON.stringify(await response.text()),
      };
    },
  });
}
