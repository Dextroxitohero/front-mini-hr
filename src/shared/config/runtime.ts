import { parsePublicEnv, type PublicConfig } from './public-env';

let cached: PublicConfig | undefined;

/**
 * Configuración pública validada a partir de import.meta.env (memoizada).
 * Lanza PublicConfigError si falta o es inválida; main.tsx lo captura y muestra un aviso.
 * En Jest este módulo se sustituye por src/test/config-runtime.mock.ts (import.meta no existe en CJS).
 */
export function getPublicConfig(): PublicConfig {
  cached ??= parsePublicEnv(import.meta.env);
  return cached;
}
