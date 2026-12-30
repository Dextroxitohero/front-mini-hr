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
 * Los cambios sobre permisos que el actor no posee se ignoran (regla 6), y todo lo que no se tocó se
 * conserva, incluidas las claves que el actor no posee o que no están en el catálogo: el `PUT` es
 * reemplazo total y omitirlas las revocaría en silencio.
 */
export function applyPermissionChanges(
  current: readonly PermissionKey[],
  changes: ReadonlyMap<PermissionKey, boolean>,
  actorPermissions: readonly PermissionKey[],
): PermissionKey[] {
  const result = new Set(current);
  for (const [key, granted] of changes) {
    if (!actorPermissions.includes(key)) {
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

/** Igualdad de conjuntos (el orden de las claves no importa). */
export function hasSamePermissions(a: readonly PermissionKey[], b: readonly PermissionKey[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((key) => right.has(key));
}
