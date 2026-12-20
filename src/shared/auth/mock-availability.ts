import { MOCK_SESSIONS } from './mock-sessions';

/**
 * Sesiones mock incluidas en este bundle, o `null` si el build es de production.
 *
 * Vite sustituye `import.meta.env.VITE_APP_ENV` por un literal en el build; con
 * `VITE_APP_ENV=production` la condición queda constante, el ternario se reduce a `null` y
 * Rollup elimina `MOCK_SESSIONS` (y sus ids) del bundle por tree-shaking. Es una segunda
 * barrera, en tiempo de build, además de la comprobación de `appEnv` en MockLoginPage.
 *
 * El código de la app debe obtener las sesiones mock **solo** desde aquí, nunca importando
 * `MOCK_SESSIONS` directamente, o volverían a entrar en el bundle de production.
 * En Jest (sin import.meta) este módulo se sustituye en src/test/setup.ts.
 */
export const AVAILABLE_MOCK_SESSIONS: typeof MOCK_SESSIONS | null =
  import.meta.env.VITE_APP_ENV === 'production' ? null : MOCK_SESSIONS;
