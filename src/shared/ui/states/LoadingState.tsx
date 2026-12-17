import { LoaderCircle } from 'lucide-react';
import { cn } from '@/shared/ui/lib/utils';

export interface LoadingStateProps {
  /** Texto anunciado a lectores de pantalla y mostrado bajo el indicador. */
  label?: string;
  className?: string;
}

export function LoadingState({ label = 'Cargando…', className }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn('flex flex-col items-center justify-center gap-3 px-6 py-10 text-muted-foreground', className)}
    >
      <LoaderCircle aria-hidden="true" className="size-8 animate-spin motion-reduce:animate-none" />
      <span className="text-sm">{label}</span>
    </div>
  );
}
