import { House, Building2, Users, UserRound, ShieldCheck, type LucideIcon } from 'lucide-react';
import { RBAC_PERMISSIONS } from '@/modules/rbac';
import { hasPermission, type EffectivePermissions, type PermissionKey } from '@/shared/auth';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** true si solo debe marcarse activo en la ruta exacta (p. ej. el inicio del ámbito). */
  end?: boolean;
  /**
   * Permiso efectivo que exige la entrada, del mismo ámbito que el menú. Sin él, la entrada se ve con cualquier sesión del
   * ámbito: es el caso de los módulos que aún no tienen permisos en el catálogo.
   */
  permission?: PermissionKey;
}

/**
 * Navegación por ámbito. Los módulos de dominio (P1+) agregan aquí sus entradas junto con
 * sus rutas. Las que hoy no llevan `permission` son de módulos sin permisos en el catálogo: al llegar
 * cada módulo, su tarea añade aquí el `permission`.
 *
 * Los menús de plataforma y de tenant son conjuntos separados (05-rbac reglas 2 y 3): `platform-*` solo en `PLATFORM_NAV`,
 * y ninguna entrada de tenant en él. Lo comprueba `__tests__/nav-permissions.test.tsx`.
 */
export const PLATFORM_NAV: readonly NavItem[] = [
  { to: '/admin', label: 'Inicio', icon: House, end: true },
  { to: '/admin/tenants', label: 'Tenants', icon: Building2 },
  { to: '/admin/roles', label: 'Roles', icon: ShieldCheck, permission: RBAC_PERMISSIONS.platformRolesRead },
];

export const TENANT_NAV: readonly NavItem[] = [
  { to: '/app', label: 'Inicio', icon: House, end: true },
  { to: '/app/empleados', label: 'Empleados', icon: Users },
  { to: '/app/roles', label: 'Roles', icon: ShieldCheck, permission: RBAC_PERMISSIONS.rolesRead },
];

export const EMPLOYEE_NAV: readonly NavItem[] = [
  { to: '/me', label: 'Inicio', icon: House, end: true },
  { to: '/me/perfil', label: 'Mi perfil', icon: UserRound },
];

/**
 * Entradas visibles con los permisos efectivos dados. Falla cerrada: mientras no estén confirmados (tabla de estados de
 * `shared/auth/permissions.ts`), las que exigen `permission` no se muestran. **Solo UX**: la página vuelve a comprobar el
 * permiso con `usePermissionsGate` y el backend autoriza cada petición.
 */
export function visibleNavItems(items: readonly NavItem[], effective: EffectivePermissions): readonly NavItem[] {
  return items.filter(({ permission }) => permission === undefined || hasPermission(effective, permission));
}
