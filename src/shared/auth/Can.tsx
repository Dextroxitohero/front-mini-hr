import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';
import {
  hasPermission,
  useEffectivePermissionsState,
  type EffectivePermissions,
  type PermissionMode,
  type PermissionRequirement,
} from './permissions';

interface DisableableProps {
  disabled?: boolean;
  'aria-describedby'?: string;
}

interface CanBaseProps {
  permission: PermissionRequirement;
  /** `all` (por defecto) o `any` cuando `permission` es una lista. */
  mode?: PermissionMode;
}

interface CanHideProps extends CanBaseProps {
  whenDenied?: 'hide';
  /** Qué mostrar en lugar de la acción. Por defecto, nada. */
  fallback?: ReactNode;
  reason?: never;
  children: ReactNode;
}

interface CanDisableProps extends CanBaseProps {
  whenDenied: 'disable';
  /** Motivo visible y asociado al control con `aria-describedby`. */
  reason: string;
  fallback?: never;
  /**
   * Un único control que aplique `disabled` y `aria-describedby` (`Button`, `button`, `input`…). Un enlace no se puede
   * deshabilitar: `<Button asChild><a>` se muestra sin permiso como un botón deshabilitado. Un enlace suelto (`<a>`,
   * `<Link>`) no está soportado aquí: usa la variante `hide`.
   */
  children: ReactElement<DisableableProps>;
}

export type CanProps = CanHideProps | CanDisableProps;

interface SlottableProps extends DisableableProps {
  asChild?: boolean;
  className?: string;
  children?: ReactNode;
  title?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}

/**
 * Con `asChild` el control delega en su hijo, que puede ignorar `disabled` (un enlace seguiría recibiendo foco y
 * navegando) o anularlo. Se descarta ese hijo y se pinta el propio control, deshabilitado, con su contenido y su nombre.
 */
function disableControl(control: ReactElement<SlottableProps>, describedBy: string) {
  const denied: SlottableProps = { disabled: true, 'aria-describedby': describedBy };
  const { asChild, children: child, className } = control.props;
  if (!asChild || !isValidElement<SlottableProps>(child)) {
    return cloneElement(control, denied);
  }
  const inner = child.props;
  return cloneElement(
    control,
    {
      ...denied,
      asChild: false,
      className: [className, inner.className].filter(Boolean).join(' '),
      title: inner.title ?? control.props.title,
      'aria-label': inner['aria-label'] ?? control.props['aria-label'],
      'aria-labelledby': inner['aria-labelledby'] ?? control.props['aria-labelledby'],
    },
    inner.children,
  );
}

function deniedReason(status: EffectivePermissions['status'], reason: string): string {
  switch (status) {
    case 'pending':
      return 'Comprobando tus permisos…';
    case 'error':
      return 'No pudimos verificar tus permisos.';
    case 'success':
      return reason;
  }
}

/**
 * Oculta (por defecto) o deshabilita con motivo una acción sin permiso. **Solo UX**: el backend vuelve a autorizar cada
 * petición, y ningún dato sensible debe depender de `<Can>` para no verse (ver `permissions.ts`). Mientras los
 * permisos cargan o si fallan, se comporta como sin permiso.
 */
export function Can(props: CanProps) {
  const reasonId = useId();
  const effective = useEffectivePermissionsState();
  const allowed = hasPermission(effective, props.permission, props.mode);

  if (props.whenDenied !== 'disable') {
    return <>{allowed ? props.children : props.fallback}</>;
  }
  const control = props.children;
  const describedBy = [control.props['aria-describedby'], reasonId].filter(Boolean).join(' ');
  return (
    <>
      {allowed ? control : disableControl(control, describedBy)}
      {allowed ? null : (
        <span id={reasonId} className="text-xs text-muted-foreground">
          {deniedReason(effective.status, props.reason)}
        </span>
      )}
    </>
  );
}
