/** Textos de los códigos de §12.1. `Map` y no un objeto: un código como `constructor` no debe encontrar nada. */
const EVENT_TYPE_LABELS: ReadonlyMap<string, string> = /* @__PURE__ */ new Map([
  ['otp', 'Código de verificación'],
  ['password-recovery', 'Recuperación de contraseña'],
  ['invitation', 'Invitación'],
  ['welcome', 'Bienvenida'],
]);

const CHANNEL_LABELS: ReadonlyMap<string, string> = /* @__PURE__ */ new Map([['email', 'Correo electrónico']]);

/** Etiqueta de un tipo de evento; uno desconocido se muestra tal cual. */
export function eventTypeLabel(eventType: string): string {
  return EVENT_TYPE_LABELS.get(eventType) ?? eventType;
}

/** Etiqueta de un canal; uno desconocido se muestra tal cual. */
export function channelLabel(channel: string): string {
  return CHANNEL_LABELS.get(channel) ?? channel;
}

export const RECIPIENT_UNAVAILABLE = 'No disponible';
