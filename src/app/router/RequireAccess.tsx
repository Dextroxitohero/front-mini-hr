import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { evaluateAccess, homePathFor, useSession, type AccessRequirement } from '@/shared/auth';
import { AccessDeniedState } from '@/shared/ui/states';

export interface RequireAccessProps extends AccessRequirement {
  children: ReactNode;
}

/**
 * Guard de rutas protegidas (solo UX; el backend vuelve a autorizar cada petición).
 * - Sin sesión: redirige a /login conservando la ruta solicitada.
 * - Sesión sin ámbito/rol: muestra acceso restringido, sin redirigir ni revelar más.
 */
export function RequireAccess({ scopes, anyRole, children }: RequireAccessProps) {
  const { session } = useSession();
  const location = useLocation();
  const decision = evaluateAccess(session, { scopes, anyRole });

  if (decision === 'unauthenticated') {
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to="/login" replace state={{ from }} />;
  }

  if (decision === 'forbidden' && session) {
    return (
      <main className="mx-auto max-w-2xl p-6">
        <AccessDeniedState
          action={
            <Link className="text-sm font-medium underline underline-offset-4" to={homePathFor(session)}>
              Ir a mi inicio
            </Link>
          }
        />
      </main>
    );
  }

  return <>{children}</>;
}
