import { Navigate, useLocation } from 'react-router';
import {
  MOCK_SESSIONS,
  homePathFor,
  safeRedirectPath,
  useSession,
  type MockSessionId,
} from '@/shared/auth';
import { getPublicConfig } from '@/shared/config';
import { Button } from '@/shared/ui/components/button';

const OPTIONS: ReadonlyArray<{ id: MockSessionId; label: string }> = [
  { id: 'superadmin', label: 'Entrar como SuperAdmin' },
  { id: 'tenantAdmin', label: 'Entrar como Admin de tenant' },
  { id: 'employee', label: 'Entrar como Empleado' },
];

function readFrom(state: unknown): unknown {
  return typeof state === 'object' && state !== null && 'from' in state ? (state as { from: unknown }).from : undefined;
}

/**
 * Inicio de sesión **mock** (ADR-004 pendiente). Solo disponible fuera de production:
 * permite elegir una identidad de prueba para recorrer rutas y layouts.
 */
export function MockLoginPage() {
  const { session, signIn } = useSession();
  const location = useLocation();
  const { appEnv } = getPublicConfig();

  // Con sesión (incluido el render inmediato tras signIn) se va al destino pedido, validado.
  if (session) {
    return <Navigate to={safeRedirectPath(readFrom(location.state), homePathFor(session))} replace />;
  }

  if (appEnv === 'production') {
    return (
      <main className="mx-auto max-w-md p-8">
        <h1 className="text-2xl font-semibold">Iniciar sesión</h1>
        <p className="mt-2 text-muted-foreground">El inicio de sesión todavía no está disponible.</p>
      </main>
    );
  }

  // La navegación la hace el <Navigate> de arriba en cuanto existe sesión.
  const handleSignIn = (id: MockSessionId) => signIn(MOCK_SESSIONS[id]);

  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Iniciar sesión (mock)</h1>
      <p className="text-sm text-muted-foreground">
        Identidades de prueba sin contraseña. El flujo real llega con el módulo de autenticación.
      </p>
      <div className="flex flex-col gap-2">
        {OPTIONS.map((option) => (
          <Button key={option.id} type="button" variant="outline" onClick={() => handleSignIn(option.id)}>
            {option.label}
          </Button>
        ))}
      </div>
    </main>
  );
}
