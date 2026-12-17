import type { ComponentType, ReactNode, SVGProps } from 'react';
import { cn } from '@/shared/ui/lib/utils';

export interface StatePanelProps {
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  description?: ReactNode;
  /** Acciones (botones/enlaces) bajo el texto. */
  actions?: ReactNode;
  /** Rol ARIA: 'status' anuncia de forma educada, 'alert' de inmediato. */
  role?: 'status' | 'alert';
  className?: string;
  children?: ReactNode;
}

/** Contenedor común de los estados de pantalla: icono, título, descripción y acciones. */
export function StatePanel({ icon: Icon, title, description, actions, role, className, children }: StatePanelProps) {
  return (
    <section
      role={role}
      aria-live={role === 'status' ? 'polite' : undefined}
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-10 text-center',
        className,
      )}
    >
      {Icon ? <Icon aria-hidden="true" className="size-10 text-muted-foreground" /> : null}
      <h2 className="text-lg font-semibold">{title}</h2>
      {description ? <div className="max-w-prose text-sm text-muted-foreground">{description}</div> : null}
      {children}
      {actions ? <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{actions}</div> : null}
    </section>
  );
}
