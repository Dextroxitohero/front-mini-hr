import { CheckCheck, CircleQuestionMark, CircleX, Clock, RotateCcw, Send, type LucideIcon } from 'lucide-react';
import { cn } from '@/shared/ui/lib/utils';
import type { NotificationStatusValue } from '../api/types';

interface StatusView {
  label: string;
  icon: LucideIcon;
  className: string;
}

const NEUTRAL = 'border-border bg-muted text-foreground';
const DONE = 'border-primary/30 bg-primary/10 text-primary';
const FAILED = 'border-destructive/40 bg-destructive/10 text-foreground';

/** `Map` y no un objeto: un estado como `constructor` no debe encontrar nada. */
const VIEWS: ReadonlyMap<unknown, StatusView> = new Map([
  ['queued', { label: 'En cola', icon: Clock, className: NEUTRAL }],
  ['sent', { label: 'Enviado', icon: Send, className: NEUTRAL }],
  ['delivered', { label: 'Entregado', icon: CheckCheck, className: DONE }],
  ['failed', { label: 'Fallido', icon: CircleX, className: FAILED }],
]);
const FAILED_RETRYABLE: StatusView = { label: 'Fallido · reintentable', icon: RotateCcw, className: FAILED };
const UNKNOWN: StatusView = { label: 'Desconocido', icon: CircleQuestionMark, className: NEUTRAL };

export interface NotificationStatusProps {
  status: NotificationStatusValue;
  /** Solo cambia el resultado con `failed` (§12.1). */
  retryable?: boolean;
}

/**
 * Estado de un mensaje. El significado lo da el texto visible; el icono, distinto en cada estado, es redundante y queda oculto
 * para lectores de pantalla, y el color solo acompaña. Un estado que no conoce se muestra como «Desconocido».
 */
export function NotificationStatus({ status, retryable = false }: NotificationStatusProps) {
  const { label, icon: Icon, className } =
    status === 'failed' && retryable ? FAILED_RETRYABLE : (VIEWS.get(status) ?? UNKNOWN);
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap', className)}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {label}
    </span>
  );
}
