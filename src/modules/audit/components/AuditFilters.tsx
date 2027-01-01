import { useRef, useState, type FormEvent } from 'react';
import { NativeSelect } from '@/modules/rbac';
import { Button } from '@/shared/ui/components/button';
import { Input } from '@/shared/ui/components/input';
import { FormField } from '@/shared/ui/form';
import { AUDIT_ACTIONS, AUDIT_OUTCOMES, AUDIT_RESOURCE_TYPES } from '../api/types';
import {
  AUDIT_FILTER_NAMES,
  FILTER_LABELS,
  auditSearch,
  type AuditFilterIssues,
  type AuditFilterName,
  type AuditFilterValues,
} from '../hooks/audit-filters';
import { actionLabel, outcomeLabel, resourceTypeLabel } from './labels';

const toOptions = (values: readonly string[], label: (value: string) => string) => values.map((value) => ({ value, label: label(value) }));

type Control = { type: 'text' | 'date' } | { type: 'select'; all: string; options: readonly { value: string; label: string }[] };

const CONTROLS: Readonly<Record<AuditFilterName, Control>> = {
  actorId: { type: 'text' },
  resourceType: { type: 'select', all: 'Todos los recursos', options: toOptions(AUDIT_RESOURCE_TYPES, resourceTypeLabel) },
  resourceId: { type: 'text' },
  action: { type: 'select', all: 'Todas las acciones', options: toOptions(AUDIT_ACTIONS, actionLabel) },
  outcome: { type: 'select', all: 'Todos los resultados', options: toOptions(AUDIT_OUTCOMES, outcomeLabel) },
  from: { type: 'date' },
  to: { type: 'date' },
};

export interface AuditFiltersProps {
  /** Filtros aplicados (los válidos de la URL). */
  filters: AuditFilterValues;
  /** `true` si la URL trae además valores ignorados: también se pueden limpiar. */
  hasIgnored: boolean;
  /** Aplica los filtros; si alguno no es válido no cambia nada y devuelve los motivos. */
  onApply: (draft: AuditFilterValues) => AuditFilterIssues;
  onClear: () => void;
}

/** Formulario de filtros. Se aplican juntos: un id a medio escribir o media fecha no lanzan peticiones. */
export function AuditFilters({ filters, hasIgnored, onApply, onClear }: AuditFiltersProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const applied = auditSearch(filters);
  const [synced, setSynced] = useState(applied);
  const [draft, setDraft] = useState<AuditFilterValues>(filters);
  const [issues, setIssues] = useState<AuditFilterIssues>({});

  // «Atrás» o un enlace cambian la URL sin desmontar el formulario.
  if (synced !== applied) {
    setSynced(applied);
    setDraft(filters);
    setIssues({});
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = onApply(draft);
    setIssues(found);
    const first = AUDIT_FILTER_NAMES.find((name) => found[name]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    }
  };
  const clear = () => {
    // El botón desaparece: sin esto el foco caería en `<body>`.
    formRef.current?.focus();
    setDraft({});
    setIssues({});
    onClear();
  };

  return (
    <form ref={formRef} aria-label="Filtros" tabIndex={-1} onSubmit={submit} className="flex flex-wrap items-start gap-4 outline-none">
      {AUDIT_FILTER_NAMES.map((name) => {
        const control = CONTROLS[name];
        const value = draft[name] ?? '';
        const change = (next: string) => setDraft((current) => ({ ...current, [name]: next }));
        return (
          <FormField key={name} label={FILTER_LABELS[name]} error={issues[name]} className="w-full sm:w-56">
            {({ id, ...aria }) =>
              control.type === 'select' ? (
                <NativeSelect id={id} value={value} onChange={change} placeholder={control.all} options={control.options} />
              ) : (
                <Input
                  {...aria}
                  id={id}
                  name={name}
                  type={control.type}
                  autoComplete="off"
                  value={value}
                  onChange={(event) => change(event.target.value)}
                />
              )
            }
          </FormField>
        );
      })}
      <div className="flex gap-2 self-end">
        <Button type="submit">Aplicar filtros</Button>
        {hasIgnored || applied || Object.values(draft).some(Boolean) ? (
          <Button type="button" variant="outline" onClick={clear}>
            Limpiar filtros
          </Button>
        ) : null}
      </div>
    </form>
  );
}
