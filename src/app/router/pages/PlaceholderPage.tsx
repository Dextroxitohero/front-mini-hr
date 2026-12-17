import { EmptyState } from '@/shared/ui/states';

export interface PlaceholderPageProps {
  title: string;
  description?: string;
}

/** Página temporal dentro de un layout hasta que existan los módulos de dominio (P1+). */
export function PlaceholderPage({ title, description = 'Esta sección estará disponible próximamente.' }: PlaceholderPageProps) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <EmptyState title="En construcción" description={description} />
    </div>
  );
}
