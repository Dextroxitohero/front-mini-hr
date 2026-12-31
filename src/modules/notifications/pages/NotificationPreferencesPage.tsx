import { EmptyState } from '@/shared/ui/states';

/**
 * Marcador de las preferencias propias (lo implementa FE-07-002), compartido por `/app` y `/me`. Solo requiere sesión (§12.4), que
 * ya comprueba `RequireAccess`: no depende de ningún permiso.
 */
export function NotificationPreferencesPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Mis preferencias de notificaciones</h1>
      <EmptyState title="Próximamente" description="Aquí podrás elegir qué notificaciones quieres recibir." />
    </div>
  );
}
