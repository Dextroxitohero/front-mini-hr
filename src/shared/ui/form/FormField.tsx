import { useId, type ReactNode } from 'react';
import { Label } from '@/shared/ui/components/label';
import { cn } from '@/shared/ui/lib/utils';

/** Props que el control debe recibir para quedar asociado a su etiqueta, ayuda y error. */
export interface FormControlProps {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
  'aria-required': true | undefined;
}

export interface FormFieldProps {
  label: ReactNode;
  description?: ReactNode;
  /** Mensaje de validación (p. ej. de `details[]` del envelope VALIDATION_FAILED). */
  error?: string;
  required?: boolean;
  /** Render del control con las props de accesibilidad ya calculadas. */
  children: (control: FormControlProps) => ReactNode;
  className?: string;
}

/**
 * Campo de formulario accesible: une etiqueta, descripción y error con el control
 * (htmlFor, aria-describedby, aria-invalid). Independiente de la librería de formularios.
 */
export function FormField({ label, description, error, required = false, children, className }: FormFieldProps) {
  const id = useId();
  const descriptionId = description ? `${id}-descripcion` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('grid gap-2', className)}>
      <Label htmlFor={id}>
        {label}
        {required ? (
          <span aria-hidden="true" className="text-destructive">
            *
          </span>
        ) : null}
      </Label>
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
        'aria-required': required ? true : undefined,
      })}
      {description ? (
        <p id={descriptionId} className="text-sm text-muted-foreground">
          {description}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
