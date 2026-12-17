import { Link } from 'react-router';
import { EmptyState } from '@/shared/ui/states';

export interface NotFoundPageProps {
  /** true fuera de un layout: la página aporta su propio landmark <main>. */
  standalone?: boolean;
}

export function NotFoundPage({ standalone = false }: NotFoundPageProps) {
  const content = (
    <EmptyState
      title="Página no encontrada"
      description="La dirección no existe o ya no está disponible."
      action={
        <Link className="text-sm font-medium underline underline-offset-4" to="/">
          Volver al inicio
        </Link>
      }
    />
  );
  return standalone ? <main className="mx-auto max-w-2xl p-6">{content}</main> : content;
}
