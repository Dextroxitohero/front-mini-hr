import type { AccessDecision, AccessRequirement, AppScope, Session } from './types';

/**
 * Decide si la sesión cumple el requisito de la ruta.
 * Es solo control de UI: la autorización real la aplica siempre el backend (Gateway/API).
 */
export function evaluateAccess(session: Session | null, requirement: AccessRequirement = {}): AccessDecision {
  if (!session) {
    return 'unauthenticated';
  }
  if (requirement.scopes && requirement.scopes.length > 0 && !requirement.scopes.includes(session.scope)) {
    return 'forbidden';
  }
  if (requirement.anyRole && requirement.anyRole.length > 0) {
    const hasRole = requirement.anyRole.some((role) => session.roles.includes(role));
    if (!hasRole) {
      return 'forbidden';
    }
  }
  return 'allowed';
}

/** Ruta de inicio por ámbito, usada tras iniciar sesión y en "/". */
export const HOME_PATH_BY_SCOPE: Readonly<Record<AppScope, string>> = {
  platform: '/admin',
  tenant: '/app',
  self: '/me',
};

export function homePathFor(session: Session): string {
  return HOME_PATH_BY_SCOPE[session.scope];
}

/**
 * Acepta solo rutas internas como destino de redirección tras login (evita open redirects):
 * deben empezar con una sola "/" y no contener esquema, "\" ni caracteres de control.
 */
export function safeRedirectPath(candidate: unknown, fallback: string): string {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 2048) {
    return fallback;
  }
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\')) {
    return fallback;
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(candidate)) {
    return fallback;
  }
  try {
    const url = new URL(candidate, 'http://internal.invalid');
    if (url.origin !== 'http://internal.invalid') {
      return fallback;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
