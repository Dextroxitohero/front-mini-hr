import { createContext, useCallback, useContext, useState, useSyncExternalStore } from 'react';
import { notifyManager, skipToken, useQuery, useQueryClient, type Query, type QueryKey } from '@tanstack/react-query';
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
 * ## Tabla de estados
 *
 * Falla cerrada: solo se concede con una respuesta confirmada. Manda la primera fila que se cumpla. «Conservar» = seguir
 * aplicando la última respuesta confirmada. Cada fila tiene su test en `__tests__/permissions.test.tsx` («tabla de
 * estados»); si cambias una, cambia las dos.
 *
 * | #  | Estado de la consulta                                          | Resultado | `status`  |
 * |----|----------------------------------------------------------------|-----------|-----------|
 * | 1  | Sin fuente (fuera del provider)                                | denegar   | `pending` |
 * | 2  | Sin datos: primera carga, en vuelo o en pausa                  | denegar   | `pending` |
 * | 3  | Error; si hay una respuesta anterior, también mientras se reintenta | denegar | `error` |
 * | 4  | Placeholder (`isPlaceholderData`): puede ser de otra identidad | denegar   | `pending` |
 * | 5  | Pausa **con** invalidación, en cualquier orden                 | denegar   | `pending` |
 * | 6  | Ya invalidada al montar el componente (sin observadores, o durante la recarga de otro) | denegar | `pending` |
 * | 7  | Mal formada: `null`, `permissions` no es un array, `scope` ausente o desconocido | denegar | `error` |
 * | 8  | Invalidada con el componente montado, recargando               | conservar | `success` |
 * | 9  | Pausa **sin** invalidación                                     | conservar | `success` |
 * | 10 | Confirmada: vigente, caducada o recargando sin invalidación    | conceder  | `success` |
 *
 * Pausa = `fetchStatus: 'paused'`: sin conexión, o con la pestaña oculta entre dos reintentos. No tiene límite de tiempo.
 *
 * Qué ocurre al reanudar una pausa:
 * - **Con** invalidación (fila 5) se sigue denegando, también con la petición ya en vuelo, hasta que llegue la respuesta.
 * - **Sin** invalidación (fila 9) nada indica que los permisos cambiaran: es una recarga normal en segundo plano, p. ej.
 *   de `refetchOnWindowFocus`. Se conserva lo confirmado durante la pausa y durante la petición, y las pantallas pueden
 *   pedir sus datos antes de que llegue la respuesta. El backend autoriza cada una de esas peticiones.
 *
 * En ambos casos, al terminar manda el resultado: la respuesta nueva, o la fila 3 si falla.
 *
 * La fila 8 es una excepción deliberada: denegar ahí desmontaría la pantalla en cada mutación y se perderían el foco, el
 * formulario y el aviso de éxito. Dura lo que la petición con sus reintentos (`shared/api/query/retry.ts`); si se pausa,
 * pasa a la fila 5.
 *
 * La fila 5 sí desmonta la pantalla. `RolesPage` guarda fuera de lo que se desmonta el borrador del formulario de rol y lo
 * restaura al volver a conceder. El resto del estado local (cambios sin guardar de la matriz de permisos, membresía
 * elegida, diálogos) se pierde: se acepta a cambio de no ofrecer acciones con permisos que pudieron retirarse.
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

function isPausedAndInvalidated(query: Query | undefined): boolean {
  return query?.state.fetchStatus === 'paused' && query.state.isInvalidated;
}

/**
 * `true` si la consulta está invalidada sin respuesta nueva y este componente ya no puede conservar la anterior: empezó a
 * observarla así (fila 6), o la recarga llegó a pausarse (fila 5).
 */
function useAwaitsRevalidation(queryKey: QueryKey): boolean {
  const cache = useQueryClient().getQueryCache();
  const query = cache.find({ queryKey, exact: true });
  // `useQuery` no avisa si se invalida una consulta que ya estaba en pausa: `fetchStatus` no cambia y `isInvalidated` no
  // forma parte de su resultado. Sin esta suscripción se seguiría concediendo.
  const subscribe = useCallback((onChange: () => void) => cache.subscribe(notifyManager.batchCalls(onChange)), [cache]);
  const pausedAndInvalidated = useSyncExternalStore(subscribe, () => isPausedAndInvalidated(query));

  const [stored, setStored] = useState(() => snapshotAtMount(query));
  let snapshot = stored;
  if (stored.query !== query || (pausedAndInvalidated && stored.unconfirmedRevision !== query?.state.dataUpdateCount)) {
    // Otra identidad (otra key) o una recarga en pausa equivalen a montar de nuevo.
    snapshot = snapshotAtMount(query);
    setStored(snapshot);
  }
  return query === undefined || (query.state.isInvalidated && query.state.dataUpdateCount === snapshot.unconfirmedRevision);
}

/**
 * Permisos efectivos vigentes en la caché. Se leen de la consulta y no de un valor copiado a un contexto. El
 * resultado de cada estado está en la tabla de la cabecera de este archivo; una respuesta mal formada se expone como `error`.
 */
export function useEffectivePermissionsState(): EffectivePermissions {
  const source = useContext(EffectivePermissionsSourceContext);
  const queryKey = source?.queryKey ?? NO_SOURCE_KEY;
  const { status, data, isPlaceholderData } = useQuery<GrantedPermissions>({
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
  if (isPlaceholderData || awaitsRevalidation) {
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
