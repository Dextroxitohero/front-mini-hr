import { useId } from 'react';
import { Button } from '@/shared/ui/components/button';
import type { Role } from '../api/types';
import { isRoleMutable } from '../hooks/useRoleMutations';

export interface RoleEditPlaceholderProps {
  role: Role;
  onClose: () => void;
}

/**
 * Stub de edición (FE-05-007). **Punto de extensión de FE-05-002**: sustituir este panel por el
 * formulario real (`name`, `description`) que use `useUpdateRole()`. No envía nada al servidor.
 * Nunca se muestra para un rol `system` (regla 4).
 */
export function RoleEditPlaceholder({ role, onClose }: RoleEditPlaceholderProps) {
  const headingId = useId();
  if (!isRoleMutable(role)) {
    return null;
  }
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <h2 id={headingId} className="text-base font-semibold">
        Editar rol «{role.name}»
      </h2>
      <p className="text-sm text-muted-foreground">
        El formulario de edición de nombre y descripción estará disponible próximamente.
      </p>
      <div>
        <Button type="button" variant="outline" onClick={onClose}>
          Cerrar
        </Button>
      </div>
    </section>
  );
}
