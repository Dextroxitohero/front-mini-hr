/**
 * Tipos de sesión **provisionales** para el frontend.
 *
 * El mecanismo de autenticación (ADR-004) y el payload de sesión/contexto (X-P1-03) aún no están
 * decididos. Estos tipos solo sirven para construir rutas protegidas y layouts con datos mock;
 * se reemplazarán por los tipos derivados del contrato cuando exista.
 */

/** Ámbito desde el que opera la persona: plataforma (SuperAdmin), un tenant, o autoservicio. */
export type AppScope = 'platform' | 'tenant' | 'self';

/** Roles mock mínimos. El catálogo real de roles/permisos llega con 05-rbac. */
export type MockRole = 'superadmin' | 'tenant_admin' | 'employee';

export interface Session {
  userId: string;
  displayName: string;
  scope: AppScope;
  roles: readonly MockRole[];
  /** Tenant activo; null en ámbito de plataforma. */
  tenantId: string | null;
}

/** Requisito de acceso de una ruta. Vacío = basta con tener sesión. */
export interface AccessRequirement {
  scopes?: readonly AppScope[];
  /** Basta con tener uno de estos roles. */
  anyRole?: readonly MockRole[];
}

export type AccessDecision = 'allowed' | 'unauthenticated' | 'forbidden';
