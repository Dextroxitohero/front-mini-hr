import type { Permission } from '../api';
import { applyPermissionChanges, buildPermissionMatrix, findRejectedKeys, hasSamePermissions } from '../components/permission-matrix-model';

function permission(resource: string, action: string): Permission {
  return { key: `${resource}:${action}`, resource, action, scope: 'tenant', description: `${action} ${resource}` };
}

describe('buildPermissionMatrix', () => {
  it('agrupa por recurso en el orden del catálogo; acciones habituales primero y el resto alfabético', () => {
    const matrix = buildPermissionMatrix([
      permission('roles', 'delete'),
      permission('payroll', 'export'),
      permission('roles', 'read'),
      permission('payroll', 'approve'),
      permission('payroll', 'read'),
    ]);

    expect(matrix.actions).toEqual(['read', 'delete', 'approve', 'export']);
    expect(matrix.rows.map((row) => row.resource)).toEqual(['roles', 'payroll']);
    expect(matrix.rows[0]!.permissions.get('delete')?.key).toBe('roles:delete');
    expect(matrix.rows[0]!.permissions.has('export')).toBe(false);
  });

  it('catálogo vacío: sin filas ni columnas', () => {
    expect(buildPermissionMatrix([])).toEqual({ actions: [], rows: [] });
  });
});

describe('applyPermissionChanges', () => {
  it('añade y quita sobre el conjunto actual y conserva lo no tocado', () => {
    const changes = new Map([
      ['a:read', false],
      ['b:read', true],
    ]);
    expect(applyPermissionChanges(['a:read', 'z:read'], changes, ['a:read', 'b:read'])).toEqual(['z:read', 'b:read']);
  });

  it('ignora cambios sobre permisos que el actor no posee (ni otorgar ni quitar)', () => {
    const changes = new Map([
      ['a:read', false],
      ['b:read', true],
    ]);
    expect(applyPermissionChanges(['a:read'], changes, [])).toEqual(['a:read']);
  });

  it('una clave desconocida no poseída se puede quitar, pero no otorgar', () => {
    const changes = new Map([
      ['old:read', false],
      ['old:write', true],
    ]);
    expect(applyPermissionChanges(['old:read', 'a:read'], changes, [], ['old:read', 'old:write'])).toEqual(['a:read']);
  });
});

it('findRejectedKeys lee `key` de cada detalle (§11.4) y solo devuelve claves enviadas', () => {
  const details = [
    { field: 'permissionKeys', issue: 'unknown_permission', key: 'old:read' },
    { field: 'permissionKeys', issue: 'unknown_permission', key: 'old:write' },
    { field: 'permissionKeys', issue: 'unknown_permission', key: 'no:enviada' },
    { field: 'permissionKeys', issue: 'a:read' },
  ];
  expect(findRejectedKeys(details, ['a:read', 'old:read', 'old:write'])).toEqual(['old:read', 'old:write']);
  expect(findRejectedKeys([], ['a:read'])).toEqual([]);
});

it('hasSamePermissions compara conjuntos sin importar el orden', () => {
  expect(hasSamePermissions(['a', 'b'], ['b', 'a'])).toBe(true);
  expect(hasSamePermissions(['a'], ['a', 'b'])).toBe(false);
  expect(hasSamePermissions(['a', 'b'], ['a', 'c'])).toBe(false);
});
