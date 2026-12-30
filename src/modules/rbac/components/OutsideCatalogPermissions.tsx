import { useId, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/shared/ui/components/button';
import type { PermissionKey } from '../api/types';

export interface OutsideCatalogPermissionsProps {
  /** Claves del conjunto que no existen en el catálogo vigente (o que el servidor rechazó por desconocidas). */
  keys: readonly PermissionKey[];
  /** Claves que el usuario ya quitó y aún no se han guardado. */
  removedKeys?: readonly PermissionKey[];
  /** Claves que el servidor señaló en `details` de `RBAC_UNKNOWN_PERMISSION`. */
  rejectedKeys?: ReadonlySet<PermissionKey>;
  disabled?: boolean;
  /** Sin `onRemove` la lista es de solo lectura. */
  onRemove?: (key: PermissionKey) => void;
}

/** Claves del rol «fuera del catálogo» (§11.4): se listan siempre y, al editar, se quitan una a una de forma explícita. */
export function OutsideCatalogPermissions({
  keys,
  removedKeys = [],
  rejectedKeys,
  disabled = false,
  onRemove,
}: OutsideCatalogPermissionsProps) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  if (keys.length === 0 && removedKeys.length === 0) {
    return null;
  }

  return (
    <div role="group" aria-labelledby={headingId} className="flex flex-col gap-2 rounded-md border p-3">
      <h3 id={headingId} ref={headingRef} tabIndex={-1} className="text-sm font-medium outline-none">
        Permisos fuera del catálogo
      </h3>
      {keys.length > 0 ? (
        <ul aria-labelledby={headingId} className="flex flex-col gap-1">
          {keys.map((key) => (
            <li key={key} className="flex flex-wrap items-center gap-2 text-sm">
              <code className="font-mono text-xs break-all">{key}</code>
              <span className="text-xs text-muted-foreground">Fuera del catálogo</span>
              {rejectedKeys?.has(key) ? <span className="text-xs text-destructive">Rechazado por el servidor</span> : null}
              {onRemove ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  aria-label={`Quitar permiso fuera del catálogo ${key}`}
                  onClick={() => {
                    // El botón desaparece con la clave: el foco pasa al título del bloque, que permanece.
                    headingRef.current?.focus();
                    onRemove(key);
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  <span aria-hidden="true">Quitar</span>
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {onRemove ? (
        <p role="status" className="text-sm text-muted-foreground">
          {removedKeys.length > 0 ? `Quitados del conjunto que se guardará: ${removedKeys.join(', ')}.` : null}
        </p>
      ) : null}
    </div>
  );
}
