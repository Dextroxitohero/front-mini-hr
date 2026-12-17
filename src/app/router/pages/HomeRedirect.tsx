import { Navigate } from 'react-router';
import { homePathFor, useSession } from '@/shared/auth';

/** "/" lleva al inicio del ámbito de la sesión o a /login. */
export function HomeRedirect() {
  const { session } = useSession();
  return <Navigate to={session ? homePathFor(session) : '/login'} replace />;
}
