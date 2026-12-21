import { House, Building2, Users, UserRound, ShieldCheck, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** true si solo debe marcarse activo en la ruta exacta (p. ej. el inicio del ámbito). */
  end?: boolean;
}

/**
 * Navegación por ámbito. Los módulos de dominio (P1+) agregan aquí sus entradas junto con
 * sus rutas; la visibilidad por permiso fino llegará con 05-rbac.
 */
export const PLATFORM_NAV: readonly NavItem[] = [
  { to: '/admin', label: 'Inicio', icon: House, end: true },
  { to: '/admin/tenants', label: 'Tenants', icon: Building2 },
  { to: '/admin/roles', label: 'Roles', icon: ShieldCheck },
];

export const TENANT_NAV: readonly NavItem[] = [
  { to: '/app', label: 'Inicio', icon: House, end: true },
  { to: '/app/empleados', label: 'Empleados', icon: Users },
  { to: '/app/roles', label: 'Roles', icon: ShieldCheck },
];

export const EMPLOYEE_NAV: readonly NavItem[] = [
  { to: '/me', label: 'Inicio', icon: House, end: true },
  { to: '/me/perfil', label: 'Mi perfil', icon: UserRound },
];
