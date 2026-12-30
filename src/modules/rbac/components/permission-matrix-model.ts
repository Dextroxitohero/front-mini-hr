import type { ErrorDetail } from '@/shared/api';
import type { Permission, PermissionKey } from '../api/types';

export interface PermissionMatrixRow {
  resource: string;
  /** Permiso por acción; una acción ausente no existe para el recurso. */
  permissions: ReadonlyMap<string, Permission>;
}

export interface PermissionMatrixModel {
  /** Columnas: primero las acciones habituales, después el resto en orden alfabético. */
  actions: readonly string[];
  /** Filas en el orden del catálogo. */
  rows: readonly PermissionMatrixRow[];
}

const COMMON_ACTIONS: readonly string[] = ['read', 'create', 'update', 'delete'];

function actionRank(action: string): number {
  const index = COMMON_ACTIONS.indexOf(action);
  return index === -1 ? COMMON_ACTIONS.length : index;
}

/** Agrupa el catálogo (`GET /permissions`) por recurso, con las acciones como columnas. */
export function buildPermissionMatrix(catalog: readonly Permission[]): PermissionMatrixModel {
  const byResource = new Map<string, Map<string, Permission>>();
  const actions = new Set<string>();
  for (const permission of catalog) {
    const row = byResource.get(permission.resource) ?? new Map<string, Permission>();
    row.set(permission.action, permission);
    byResource.set(permission.resource, row);
    actions.add(permission.action);
  }
  return {
    actions: [...actions].sort((a, b) => actionRank(a) - actionRank(b) || a.localeCompare(b)),
    rows: [...byResource].map(([resource, permissions]) => ({ resource, permissions })),
  };
}

/**
 * Conjunto completo resultante de aplicar los cambios del usuario sobre los permisos actuales del rol.
 * Los cambios sobre permisos que el actor no posee se ignoran (regla 6), salvo **quitar** una clave de
 * `unknownKeys` (fuera del catálogo): quitarla no es escalamiento (§11.4). Todo lo que no se tocó se conserva:
 * el `PUT` es reemplazo total y omitirlo lo revocaría en silencio.
 */
export function applyPermissionChanges(
  current: readonly PermissionKey[],
  changes: ReadonlyMap<PermissionKey, boolean>,
  actorPermissions: readonly PermissionKey[],
  unknownKeys: readonly PermissionKey[] = [],
): PermissionKey[] {
  const result = new Set(current);
  for (const [key, granted] of changes) {
    const allowed = actorPermissions.includes(key) || (!granted && unknownKeys.includes(key));
    if (!allowed) {
      continue;
    }
    if (granted) {
      result.add(key);
    } else {
      result.delete(key);
    }
  }
  return [...result];
}

/**
 * Claves enviadas que el servidor señala en `details` de `RBAC_UNKNOWN_PERMISSION`. §11.3 no fija en qué campo
 * del detalle va la clave, así que se busca en sus valores; solo cuentan las enviadas, nunca texto del servidor.
 */
export function findRejectedKeys(details: readonly ErrorDetail[], sent: readonly PermissionKey[]): PermissionKey[] {
  const values = new Set<unknown>(details.flatMap((detail) => Object.values(detail)));
  return sent.filter((key) => values.has(key));
}

/** Igualdad de conjuntos (el orden de las claves no importa). */
export function hasSamePermissions(a: readonly PermissionKey[], b: readonly PermissionKey[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((key) => right.has(key));
}
