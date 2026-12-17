import { toast } from 'sonner';

export interface NotifyErrorOptions {
  /** Mensaje seguro para mostrar (p. ej. `error.message` del envelope). */
  description?: string;
  /** requestId del envelope / cabecera X-Request-Id, para soporte. */
  requestId?: string;
}

/**
 * Notificaciones de la app. Los toasts son efímeros: no deben ser el único lugar donde
 * aparece información importante (los errores de pantalla usan ErrorState).
 */
export const notify = {
  success(message: string, description?: string) {
    return toast.success(message, { description });
  },
  info(message: string, description?: string) {
    return toast.info(message, { description });
  },
  error(message: string, { description, requestId }: NotifyErrorOptions = {}) {
    const details = [description, requestId ? `Folio de soporte: ${requestId}` : undefined].filter(Boolean).join(' · ');
    return toast.error(message, { description: details || undefined });
  },
  dismiss(id?: string | number) {
    toast.dismiss(id);
  },
};
