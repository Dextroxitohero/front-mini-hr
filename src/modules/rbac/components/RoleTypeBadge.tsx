import { Lock, PencilRuler } from 'lucide-react';
import { cn } from '@/shared/ui/lib/utils';
import type { RoleType } from '../api/types';
import { ROLE_TYPE_LABELS } from './labels';

/**
 * Tipo de rol. Los de sistema se distinguen visualmente (candado, estilo) y semánticamente (texto
 * accesible "protegido"), porque no se editan ni eliminan (spec regla 4; acciones en FE-05-007).
 */
export function RoleTypeBadge({ type }: { type: RoleType }) {
  const isSystem = type === 'system';
  const Icon = isSystem ? Lock : PencilRuler;
  return (
    <span
      data-role-type={type}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium',
        isSystem ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border bg-muted text-muted-foreground',
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {ROLE_TYPE_LABELS[type]}
      {isSystem ? <span className="sr-only"> (protegido: no se puede editar ni eliminar)</span> : null}
    </span>
  );
}
