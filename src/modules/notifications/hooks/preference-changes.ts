import type { NotificationPreference, NotificationPreferenceInput } from '../api/types';

/** Lo que la persona cambió y aún no guardó, por `preferenceId`. No es una copia de la lista: se aplica sobre la vigente. */
export type PreferenceDraft = ReadonlyMap<string, boolean>;

/** Clave de una combinación. JSON y no un separador: los códigos son abiertos y podrían contenerlo. */
export function preferenceId({ eventType, channel }: Pick<NotificationPreference, 'eventType' | 'channel'>): string {
  return JSON.stringify([eventType, channel]);
}

/** Valor que muestra la UI. Un crítico siempre está activado, aunque se hubiera cambiado antes de que el servidor lo marcara así. */
export function isAllowed(preference: NotificationPreference, draft: PreferenceDraft): boolean {
  return preference.critical || (draft.get(preferenceId(preference)) ?? preference.allowed);
}

/** Elementos del `PUT` de §12.2: solo las combinaciones que difieren de lo guardado, y nunca un crítico. */
export function changedPreferences(
  preferences: readonly NotificationPreference[],
  draft: PreferenceDraft,
): NotificationPreferenceInput[] {
  return preferences
    .filter((preference) => !preference.critical && isAllowed(preference, draft) !== preference.allowed)
    .map(({ eventType, channel, allowed }) => ({ eventType, channel, allowed: !allowed }));
}
