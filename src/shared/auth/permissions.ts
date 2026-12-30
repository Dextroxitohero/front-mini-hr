import { createContext, useContext } from 'react';
import { skipToken, useQuery, type QueryKey } from '@tanstack/react-query';
import type { AppScope } from './types';

/**
 * Permisos efectivos para la UI (FE-05-005). **Solo UX, no es seguridad**: sirve para ocultar o deshabilitar
 * acciones que el backend rechazaría. La autorización real la hace siempre el backend en cada petición (05-rbac
 * regla 1). No uses `usePermission`/`<Can>` para proteger datos sensibles: si no deben verse, el backend no debe
 * enviarlos; lo que ya llegó al navegador es accesible aunque no se pinte.
 *
 * La fuente es `GET /api/v1/permissions/effective` (§11.2). `shared` no conoce el adaptador: quien lo tenga indica
 * cómo consultarlo con `EffectivePermissionsSourceContext` (hoy `RbacApiProvider`; mock tipado hasta ADR-004).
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
  if (effective.status !== 'success' || !Array.isArray(effective.permissions)) {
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
 * Permisos efectivos vigentes en la caché. Se leen de la consulta y no de un valor copiado a un contexto: así todos los
 * componentes ven lo mismo en el mismo render, también justo después de invalidarla.
 */
export function useEffectivePermissionsState(): EffectivePermissions {
  const source = useContext(EffectivePermissionsSourceContext);
  const { status, data } = useQuery<GrantedPermissions>({
    queryKey: source?.queryKey ?? NO_SOURCE_KEY,
    queryFn: source?.queryFn ?? skipToken,
    // Montar otro `<Can>` no repite una petición ya resuelta o fallida; sí la hace si nadie la pidió todavía.
    refetchOnMount: false,
    retryOnMount: false,
  });
  // Si una recarga falla, `data` conserva la respuesta anterior: manda `status`, y no se concede nada.
  return status === 'success' ? { status, scope: data.scope, permissions: data.permissions } : { status };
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
