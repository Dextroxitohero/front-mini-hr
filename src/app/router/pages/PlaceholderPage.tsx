import { useSession } from '@/shared/auth';
import { Button } from '@/shared/ui/components/button';

export interface PlaceholderPageProps {
  title: string;
}

/** Página temporal de cada ámbito hasta que existan los layouts (FE-01-002) y módulos (P1+). */
export function PlaceholderPage({ title }: PlaceholderPageProps) {
  const { session, signOut } = useSession();
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-3 p-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {session ? <p className="text-muted-foreground">Sesión: {session.displayName}</p> : null}
      <div>
        <Button type="button" variant="outline" onClick={signOut}>
          Cerrar sesión
        </Button>
      </div>
    </main>
  );
}
