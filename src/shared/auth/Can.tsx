import { cloneElement, createElement, isValidElement, useId, type CSSProperties, type ReactElement, type ReactNode } from 'react';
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
   * suelto (`<a href>`, `<Link to>`) se muestra sin destino, `<Button asChild><a>` como un botón deshabilitado y los
   * enlaces dentro del control como texto; ninguno es operable con teclado. No se puede detectar un enlace que pinte un
   * componente propio sin `href` ni `to` en sus props, ni uno que llegue por una función o por otra prop que no sea
   * `children`: usa la variante `hide`.
   */
  children: ReactElement<DisableableProps>;
}

export type CanProps = CanHideProps | CanDisableProps;

/** Estado que `NavLink` pasa a sus funciones. Un enlace neutralizado no lleva a ningún sitio: nunca está activo. */
const INACTIVE_LINK = { isActive: false, isPending: false, isTransitioning: false };

type LinkStateFunction<T> = (state: typeof INACTIVE_LINK) => T;

interface SlottableProps extends DisableableProps {
  asChild?: boolean;
  id?: string;
  /** `NavLink` admite funciones en `className`, `style` y `children`. */
  className?: string | LinkStateFunction<string | undefined>;
  style?: CSSProperties | LinkStateFunction<CSSProperties | undefined>;
  children?: ReactNode | LinkStateFunction<ReactNode>;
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

/**
 * `className`, `style` y `children` sin funciones: en un enlace se resuelven como `NavLink` inactivo; en cualquier otro
 * componente se descartan, porque no se sabe con qué argumentos llamarlas.
 */
function resolvedProps(element: ReactElement<SlottableProps>) {
  const resolve = <T,>(value: T | LinkStateFunction<T>): T | undefined => {
    if (typeof value !== 'function') {
      return value;
    }
    return isLink(element) ? (value as LinkStateFunction<T>)(INACTIVE_LINK) : undefined;
  };
  const { className, style, children } = element.props;
  return {
    className: resolve<string | undefined>(className),
    style: resolve<CSSProperties | undefined>(style),
    children: resolve<ReactNode>(children),
  };
}

/** Lo que se conserva de un enlace al neutralizarlo: aspecto y nombre, nunca el destino ni los manejadores. */
function inertProps(link: ReactElement<SlottableProps>) {
  const { props } = link;
  const { id, title } = props;
  const { className, style } = resolvedProps(link);
  return { id, className, style, title, 'aria-label': props['aria-label'], 'aria-labelledby': props['aria-labelledby'] };
}

/** Cambia por texto los enlaces del contenido, a cualquier profundidad: dentro de un control deshabilitado navegarían. */
function withoutLinks(node: ReactNode): ReactNode {
  if (Array.isArray(node)) {
    return node.map(withoutLinks);
  }
  if (!isValidElement<SlottableProps>(node)) {
    return node;
  }
  if (isLink(node)) {
    return createElement('span', { key: node.key, ...inertProps(node) }, ...childrenWithoutLinks(resolvedProps(node).children));
  }
  return cloneElement(node, undefined, ...childrenWithoutLinks(node.props.children));
}

/**
 * Hijos para `createElement`/`cloneElement`, como argumentos sueltos: conservan su posición y su `key`, así que lo que no
 * es un enlace no se vuelve a montar (ni pierde su estado) al conceder o denegar. Una función se deja como está.
 */
function childrenWithoutLinks(children: SlottableProps['children']): ReactNode[] {
  if (children == null) {
    return [];
  }
  return (Array.isArray(children) ? children : [children]).map(withoutLinks);
}

/**
 * Un enlace ignora `disabled`: seguiría recibiendo foco y navegando.
 * - Enlace suelto: se pinta un `<a>` sin destino ni manejadores, con `aria-disabled`; así no entra en el orden de Tab.
 * - Con `asChild` el control delega en su hijo, que puede ignorar `disabled` o anularlo. Se descarta ese hijo (y los que
 *   a su vez deleguen con `asChild`) y se pinta el propio control, deshabilitado, con el contenido y el nombre del último.
 * - Cualquier otro control se deshabilita, y los enlaces que contenga pasan a ser texto.
 */
function disableControl(control: ReactElement<SlottableProps>, describedBy: string) {
  if (isLink(control)) {
    return cloneElement(
      <a
        {...inertProps(control)}
        role="link"
        aria-disabled="true"
        aria-describedby={describedBy}
        className={[resolvedProps(control).className, 'pointer-events-none opacity-50'].filter(Boolean).join(' ')}
      />,
      undefined,
      ...childrenWithoutLinks(resolvedProps(control).children),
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
    return cloneElement(control, denied, ...childrenWithoutLinks(control.props.children));
  }
  // Manda el valor más interno, que es el que se vería con permiso.
  const innermost = (name: 'title' | 'aria-label' | 'aria-labelledby') =>
    chain.reduce<string | undefined>((value, { props }) => props[name] ?? value, undefined);
  return cloneElement(
    control,
    {
      ...denied,
      asChild: false,
      className: chain.map((element) => resolvedProps(element).className).filter(Boolean).join(' '),
      title: innermost('title'),
      'aria-label': innermost('aria-label'),
      'aria-labelledby': innermost('aria-labelledby'),
      // Sin contenido, `cloneElement` dejaría el hijo original, que es el enlace.
      children: undefined,
    },
    ...childrenWithoutLinks(resolvedProps(last).children),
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
