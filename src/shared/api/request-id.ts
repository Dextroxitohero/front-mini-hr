/** Cabecera de correlación (contracts/API.md §4). */
export const REQUEST_ID_HEADER = 'X-Request-Id';

/** Formato aceptado por el Gateway: 1..128 caracteres `[A-Za-z0-9._-]` (§4). */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export function isValidRequestId(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID_PATTERN.test(value);
}

function uuidFromRandomBytes(bytes: Uint8Array): string {
  // UUID v4 (RFC 9562): versión 4 y variante 10xx.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Genera un `X-Request-Id` (UUID v4). Usa `crypto.randomUUID` y, si el navegador no lo expone
 * (contexto no seguro), `crypto.getRandomValues`. Es un id de trazabilidad, no un secreto (§4).
 */
export function generateRequestId(): string {
  const cryptoApi: Crypto | undefined = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return uuidFromRandomBytes(bytes);
}
