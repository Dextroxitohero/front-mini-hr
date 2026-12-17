import { Link } from 'react-router';
import { EmptyState } from '@/shared/ui/states';

export function NotFoundPage() {
  return (
    <main className="mx-auto max-w-2xl p-6">
      <EmptyState
        title="Página no encontrada"
        description="La dirección no existe o ya no está disponible."
        action={
          <Link className="text-sm font-medium underline underline-offset-4" to="/">
            Volver al inicio
          </Link>
        }
      />
    </main>
  );
}
