import { civilDateInZone, toInstant, type CivilDate, type IanaTimeZone, type IsoInstant } from '@/shared/datetime';
import { AUDIT_DEFAULT_RANGE_DAYS, AUDIT_MAX_RANGE_DAYS } from '../api/types';

const MINUTE_MS = 60_000;
const DAY_MINUTES = 1_440;
const DAY_MS = DAY_MINUTES * MINUTE_MS;

function addDays(date: CivilDate, days: number): CivilDate {
  return toInstant(new Date(Date.parse(`${date}T00:00:00.000Z`) + days * DAY_MS)).slice(0, 10);
}

/**
 * Primer instante (ms) de una fecha civil en la zona. Se busca por bisección, al minuto, alrededor de la medianoche UTC: así vale
 * también el día en que el cambio de horario se salta la medianoche.
 */
function startOfDay(date: CivilDate, timeZone: IanaTimeZone): number {
  const midnight = Date.parse(`${date}T00:00:00.000Z`);
  // Las zonas van de -12 h a +14 h: un día antes aún no es `date` y un día después ya lo es.
  let before = -DAY_MINUTES;
  let reached = DAY_MINUTES;
  while (reached - before > 1) {
    const middle = Math.floor((before + reached) / 2);
    if (civilDateInZone(toInstant(new Date(midnight + middle * MINUTE_MS)), timeZone) < date) {
      before = middle;
    } else {
      reached = middle;
    }
  }
  return midnight + reached * MINUTE_MS;
}

export type DateRangeIssue = 'order' | 'too_long';

export type DateRange =
  | { issue: DateRangeIssue }
  /** Días incluidos, e instantes de §13.2: `from`, inclusivo, abre el primer día; `to`, exclusivo, abre el siguiente al último. */
  | { issue?: undefined; firstDay: CivilDate; lastDay: CivilDate; from: IsoInstant; to: IsoInstant };

/**
 * Periodo de días completos en la zona de la sesión. Con un solo extremo, el otro se completa aquí, para que no dependa de cómo lo
 * haga el servidor: hasta hoy, o los 30 días que acaban en `to`.
 */
export function resolveDateRange(
  { from, to }: { from?: CivilDate; to: CivilDate } | { from: CivilDate; to?: CivilDate },
  timeZone: IanaTimeZone,
  now: Date,
): DateRange {
  const lastDay = to ?? civilDateInZone(toInstant(now), timeZone);
  const firstDay = from ?? addDays(lastDay, 1 - AUDIT_DEFAULT_RANGE_DAYS);
  if (firstDay > lastDay) {
    return { issue: 'order' };
  }
  const start = startOfDay(firstDay, timeZone);
  const end = startOfDay(addDays(lastDay, 1), timeZone);
  if (end - start > AUDIT_MAX_RANGE_DAYS * DAY_MS) {
    return { issue: 'too_long' };
  }
  return { firstDay, lastDay, from: toInstant(new Date(start)), to: toInstant(new Date(end)) };
}
