import { createContext, useContext, useState } from 'react';
import { skipToken, useQuery, useQueryClient, type Query, type QueryKey } from '@tanstack/react-query';
import type { AppScope } from './types';

/**
 * Permisos efectivos para la UI (FE-05-005). **Solo UX, no es seguridad**: sirve para ocultar o deshabilitar
 * acciones que el backend rechazaría. La autorización real la hace siempre el backend en cada petición (05-rbac
 * regla 1). No uses `usePermission`/`<Can>` para proteger datos sensibles: si no deben verse, el backend no debe
 * enviarlos; lo que ya llegó al navegador es accesible aunque no se pinte.
 *
 * La fuente es `GET /api/v1/permissions/effective` (§11.2). `shared` no conoce el adaptador: quien lo tenga indica
 * cómo consultarlo con `EffectivePermissionsSourceContext` (hoy `RbacApiProvider`; mock tipado hasta ADR-004).
 *
 * Falla cerrada. Se deniega **todo** en estos estados:
 * - sin fuente (fuera del provider);
 * - cargando por primera vez;
 * - con la petición en pausa (`fetchStatus: 'paused'`: sin conexión, o con la pestaña oculta entre dos reintentos), aunque
 *   el componente ya estuviera montado: esa espera no tiene límite;
 * - con error, aunque la caché conserve una respuesta anterior;
 * - con datos provisionales (`isPlaceholderData`), que pueden ser de otra identidad;
 * - si al montar el componente la respuesta en caché ya estaba invalidada, hasta que llegue la nueva;
 * - con una respuesta mal formada: `null`, `permissions` que no es un array o `scope` ausente o desconocido.
 *
 * Excepción deliberada: si se invalida mientras el componente ya está montado, conserva la última respuesta confirmada
 * durante la recarga. Denegar ahí desmontaría la pantalla en cada mutación y se perderían el foco, el formulario y el
 * aviso de éxito. Al terminar la recarga manda su resultado, y si falla se deniega. La ventana dura lo que la petición
 * con sus reintentos y esperas (`shared/api/query/retry.ts`). Si la petición se pausa, la excepción termina: al
 * reanudarse no se vuelve a conceder nada hasta que llegue la respuesta.
 */

/** Clave `recurso:acción` (p. ej. `roles:read`). El catálogo real lo publica el backend. */
export type PermissionKey = string;

/** Parte de `AuthorizationContext` (§11.1) que necesita la UI para decidir. */
export interface GrantedPermissions {
  scope: AppScope;
  permissions: readonly PermissionKey[];
}

/** Consulta de los permisos efectivos. La key debe incluir la identidad de sesión: nunca se reutilizan entre identidades. */
export interface EffectivePermissionsSource {
  queryKey: QueryKey;
  queryFn: (context: { signal: AbortSignal }) => Promise<GrantedPermissions>;
}

export type EffectivePermissions =
  | { status: 'pending' | 'error' }
  | ({ status: 'success' } & GrantedPermissions);

/** `null` = el permiso no existe en el ámbito activo (o aún no se conoce): nunca se concede. */
export type PermissionRequirement = PermissionKey | null | readonly (PermissionKey | null)[];

/** `all` (por defecto): se exigen todas las claves. `any`: basta con una. */
export type PermissionMode = 'all' | 'any';

const PLATFORM_RESOURCE_PREFIX = 'platform-';

const KNOWN_SCOPES: readonly unknown[] = ['platform', 'tenant', 'self'] satisfies AppScope[];

/** La respuesta llega de la red: su tipo no garantiza su forma. */
function isWellFormed(granted: Partial<GrantedPermissions> | null | undefined): granted is GrantedPermissions {
  return KNOWN_SCOPES.includes(granted?.scope) && Array.isArray(granted?.permissions);
}

/**
 * Evalúa un requisito, siempre fail-closed: cargando, con error, sin claves o con una respuesta mal formada → `false`.
 * Las claves de plataforma (`platform-*`) y las de tenant son conjuntos disjuntos (ADR-008): una clave solo cuenta en
 * su ámbito, aunque la respuesta la incluyera. Comparación exacta: `platform-roles:read` no concede `roles:read`.
 */
export function hasPermission(
  effective: EffectivePermissions,
  requirement: PermissionRequirement,
  mode: PermissionMode = 'all',
): boolean {
  if (effective.status !== 'success' || !isWellFormed(effective)) {
    return false;
  }
  const { scope, permissions } = effective;
  const isHeld = (key: PermissionKey | null) =>
    key !== null && key.startsWith(PLATFORM_RESOURCE_PREFIX) === (scope === 'platform') && permissions.includes(key);
  const keys = typeof requirement === 'string' || requirement === null ? [requirement] : requirement;
  if (keys.length === 0) {
    return false;
  }
  return mode === 'any' ? keys.some(isHeld) : keys.every(isHeld);
}

/** Sin fuente no hay permisos conocidos y se deniega todo. */
export const EffectivePermissionsSourceContext = createContext<EffectivePermissionsSource | null>(null);

const NO_SOURCE_KEY: QueryKey = ['effective-permissions', 'no-source'];

/**
 * Montar otro `<Can>` no repite una petición resuelta. Sí la hace si está invalidada: el primero en montarse la pide y
 * los demás comparten la que está en vuelo. Tras un fallo solo se reintenta si nadie más la observa (el recuento ya
 * incluye al que se monta), para que cada `<Can>` nuevo de una pantalla con error no lance otra.
 */
function shouldFetchOnMount(query: Query<GrantedPermissions>): boolean {
  return query.state.isInvalidated && (query.state.status !== 'error' || query.getObserversCount() <= 1);
}

function snapshotAtMount(query: Query | undefined) {
  return { query, unconfirmedRevision: query?.state.isInvalidated ? query.state.dataUpdateCount : null };
}

/**
 * `true` si la consulta está invalidada sin respuesta nueva y este componente ya no puede conservar la anterior: empezó a
 * observarla así, o la recarga llegó a pausarse.
 */
function useAwaitsRevalidation(queryKey: QueryKey): boolean {
  const query = useQueryClient().getQueryCache().find({ queryKey, exact: true });
  const [stored, setStored] = useState(() => snapshotAtMount(query));
  let snapshot = stored;
  const pausedUnconfirmed =
    query?.state.fetchStatus === 'paused' &&
    query.state.isInvalidated &&
    stored.unconfirmedRevision !== query.state.dataUpdateCount;
  if (stored.query !== query || pausedUnconfirmed) {
    // Otra identidad (otra key) o una recarga en pausa equivalen a montar de nuevo.
    snapshot = snapshotAtMount(query);
    setStored(snapshot);
  }
  return query === undefined || (query.state.isInvalidated && query.state.dataUpdateCount === snapshot.unconfirmedRevision);
}

/**
 * Permisos efectivos vigentes en la caché. Se leen de la consulta y no de un valor copiado a un contexto. Los estados
 * que deniegan están en la cabecera de este archivo; una respuesta mal formada se expone como `error`.
 */
export function useEffectivePermissionsState(): EffectivePermissions {
  const source = useContext(EffectivePermissionsSourceContext);
  const queryKey = source?.queryKey ?? NO_SOURCE_KEY;
  const { status, data, isPlaceholderData, fetchStatus } = useQuery<GrantedPermissions>({
    queryKey,
    queryFn: source?.queryFn ?? skipToken,
    refetchOnMount: shouldFetchOnMount,
    retryOnMount: shouldFetchOnMount,
    // `fetchStatus`: avisa de la pausa y, si la respuesta nueva es igual a la anterior, de que ya se confirmó.
    notifyOnChangeProps: ['status', 'data', 'isPlaceholderData', 'fetchStatus'],
  });
  const awaitsRevalidation = useAwaitsRevalidation(queryKey);
  // Si una recarga falla, `data` conserva la respuesta anterior: manda `status`, y no se concede nada.
  if (status !== 'success') {
    return { status };
  }
  if (isPlaceholderData || fetchStatus === 'paused' || awaitsRevalidation) {
    return { status: 'pending' };
  }
  return isWellFormed(data) ? { status, scope: data.scope, permissions: data.permissions } : { status: 'error' };
}

/** `true` solo si los permisos efectivos ya cargaron y cumplen el requisito. Solo UX: ver la nota de este archivo. */
export function usePermission(requirement: PermissionRequirement, { mode }: { mode?: PermissionMode } = {}): boolean {
  return hasPermission(useEffectivePermissionsState(), requirement, mode);
}

/** Ámbito del contexto efectivo, o `null` mientras no se conozca. */
export function usePermissionScope(): AppScope | null {
  const effective = useEffectivePermissionsState();
  return effective.status === 'success' ? effective.scope : null;
}
