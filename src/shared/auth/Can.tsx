import { Children, cloneElement, isValidElement, useId, type CSSProperties, type ReactElement, type ReactNode } from 'react';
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
   * Un único control que aplique `disabled` y `aria-describedby` (`Button`, `button`, `input`…). Sin permiso, un enlace
   * suelto (`<a href>`, `<Link to>`) se muestra sin destino y `<Button asChild><a>` como un botón deshabilitado; ninguno
   * es operable con teclado. Un componente propio que pinte un enlace por dentro, sin `href` ni `to` en sus props, no se
   * puede detectar: usa la variante `hide`.
   */
  children: ReactElement<DisableableProps>;
}

export type CanProps = CanHideProps | CanDisableProps;

interface SlottableProps extends DisableableProps {
  asChild?: boolean;
  id?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  title?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  href?: unknown;
  to?: unknown;
}

/** `<a>`, o un componente con `href` o `to` (`Link`, `NavLink`). Un `<use href>` de un icono no es un enlace. */
function isLink({ type, props }: ReactElement<SlottableProps>): boolean {
  return typeof type === 'string' ? type === 'a' : (props.href ?? props.to) != null;
}

/** Lo que se conserva de un enlace al neutralizarlo: aspecto y nombre, nunca el destino ni los manejadores. */
function inertProps({ props }: ReactElement<SlottableProps>) {
  const { id, className, style, title } = props;
  return { id, className, style, title, 'aria-label': props['aria-label'], 'aria-labelledby': props['aria-labelledby'] };
}

/** Cambia por texto los enlaces del contenido, a cualquier profundidad: dentro de un botón deshabilitado navegarían. */
function withoutLinks(node: ReactNode): ReactNode {
  if (Array.isArray(node)) {
    return Children.map(node, withoutLinks);
  }
  if (!isValidElement<SlottableProps>(node)) {
    return node;
  }
  const { children } = node.props;
  if (isLink(node)) {
    return (
      <span key={node.key} {...inertProps(node)}>
        {withoutLinks(children)}
      </span>
    );
  }
  return children == null ? node : cloneElement(node, undefined, withoutLinks(children));
}

/**
 * Un enlace ignora `disabled`: seguiría recibiendo foco y navegando.
 * - Enlace suelto: se pinta un `<a>` sin destino ni manejadores, con `aria-disabled`; así no entra en el orden de Tab.
 * - Con `asChild` el control delega en su hijo, que puede ignorar `disabled` o anularlo. Se descarta ese hijo (y los que
 *   a su vez deleguen con `asChild`) y se pinta el propio control, deshabilitado, con el contenido y el nombre del último.
 */
function disableControl(control: ReactElement<SlottableProps>, describedBy: string) {
  if (isLink(control)) {
    return (
      <a
        {...inertProps(control)}
        role="link"
        aria-disabled="true"
        aria-describedby={describedBy}
        className={[control.props.className, 'pointer-events-none opacity-50'].filter(Boolean).join(' ')}
      >
        {withoutLinks(control.props.children)}
      </a>
    );
  }
  const denied: SlottableProps = { disabled: true, 'aria-describedby': describedBy };
  const chain = [control];
  let last = control;
  while (last.props.asChild && isValidElement<SlottableProps>(last.props.children)) {
    last = last.props.children;
    chain.push(last);
  }
  if (last === control) {
    return cloneElement(control, denied);
  }
  // Manda el valor más interno, que es el que se vería con permiso.
  const innermost = (name: 'title' | 'aria-label' | 'aria-labelledby') =>
    chain.reduce<string | undefined>((value, { props }) => props[name] ?? value, undefined);
  return cloneElement(
    control,
    {
      ...denied,
      asChild: false,
      className: chain.map(({ props }) => props.className).filter(Boolean).join(' '),
      title: innermost('title'),
      'aria-label': innermost('aria-label'),
      'aria-labelledby': innermost('aria-labelledby'),
    },
    withoutLinks(last.props.children),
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
