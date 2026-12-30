import { browserTimeZone, isValidTimeZone, type IanaTimeZone } from '@/shared/datetime';

/**
 * Zona IANA en la que se muestran las fechas de la sesión. **Provisional**: ni la sesión mock ni `AuthorizationContext`
 * (§11.1) traen todavía `timeZone`, así que se usa la del navegador, el respaldo previsto en `@/shared/datetime`. Cuando la
 * sesión la incluya (ADR-004), se lee aquí y no cambia nada más. Si el navegador da una zona que el contrato no admite
 * (p. ej. `Etc/GMT+6`), se usa UTC: la fecha sigue siendo correcta y la vista indica siempre la zona aplicada.
 */
export function useSessionTimeZone(): IanaTimeZone {
  const timeZone = browserTimeZone();
  return isValidTimeZone(timeZone) ? timeZone : 'UTC';
}
