import { useSyncExternalStore } from 'react';
import { civilDateInZone, toInstant, type CivilDate, type IanaTimeZone } from '@/shared/datetime';

const CHECK_INTERVAL_MS = 60_000;

/** Se comprueba cada minuto, y no con un temporizador hasta la medianoche, porque este se retrasa si el equipo se suspende. */
function subscribe(onCheck: () => void): () => void {
  const timer = setInterval(onCheck, CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', onCheck);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onCheck);
  };
}

export const todayIn = (timeZone: IanaTimeZone): CivilDate => civilDateInZone(toInstant(new Date()), timeZone);

/** Fecha actual en la zona. Solo cambia, y solo vuelve a renderizar, al pasar la medianoche de esa zona. */
export function useToday(timeZone: IanaTimeZone): CivilDate {
  return useSyncExternalStore(subscribe, () => todayIn(timeZone));
}
