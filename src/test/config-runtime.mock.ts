import type { PublicConfig } from '@/shared/config/public-env';

/** Sustituto de src/shared/config/runtime.ts en Jest (sin import.meta.env). */
export const testPublicConfig: PublicConfig = {
  appEnv: 'development',
  apiBaseUrl: 'http://localhost:3000',
  apiOrigin: 'http://localhost:3000',
};

export function getPublicConfig(): PublicConfig {
  return testPublicConfig;
}
