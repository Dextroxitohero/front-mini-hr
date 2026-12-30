import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ErrorState } from '@/shared/ui/states';
import type { PermissionsGate } from '../hooks/usePermissionsGate';

export interface PermissionsErrorStateProps {
  error: Extract<PermissionsGate, { status: 'error' }>;
  /** Elemento que sigue montado cuando desaparece el error (título o contenedor), con `tabIndex={-1}`. */
  focusTarget: RefObject<HTMLElement | null>;
}

/**
 * Error al cargar los permisos efectivos, con «Reintentar». Al reintentar, la carga sustituye al error y el botón
 * desaparece: el foco pasa a `focusTarget` en vez de caer en `<body>`, también si la recarga la lanzó otro.
 */
export function PermissionsErrorState({ error, focusTarget }: PermissionsErrorStateProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    // Se lee al desmontar: el destino puede montarse después que este componente.
    const moveFocus = () => focusTarget.current?.focus();
    return () => {
      if (container?.contains(document.activeElement)) {
        moveFocus();
      }
    };
  }, [focusTarget]);

  return (
    <div ref={containerRef}>
      <ErrorState
        title="No pudimos verificar tus permisos"
        description={error.description}
        requestId={error.requestId}
        onRetry={() => {
          // Explícito: en Safari un clic no enfoca el botón.
          focusTarget.current?.focus();
          error.retry();
        }}
      />
    </div>
  );
}
