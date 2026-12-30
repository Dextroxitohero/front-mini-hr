import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { ApiError } from '@/shared/api';
import { toApiError } from '@/shared/api/query';
import { Button } from '@/shared/ui/components/button';
import { Input } from '@/shared/ui/components/input';
import { Textarea } from '@/shared/ui/components/textarea';
import { FormField } from '@/shared/ui/form';
import { ErrorState } from '@/shared/ui/states';
import { notify } from '@/shared/ui/toast';
import { ROLE_DESCRIPTION_MAX_LENGTH, ROLE_NAME_MAX_LENGTH, type Role } from '../api/types';
import { isRoleMutable, useCreateRole, useUpdateRole } from '../hooks/useRoleMutations';
import {
  ROLE_FORM_FIELDS,
  emptyRoleFormValues,
  hasErrors,
  mapRoleServerError,
  toCreateInput,
  toUpdateInput,
  validateRoleForm,
  type RoleFormErrors,
  type RoleFormField,
  type RoleFormValues,
} from './role-form-validation';

export interface RoleFormProps {
  /** Rol `custom` a editar; sin él, el formulario crea un rol de tenant. */
  role?: Role | null;
  /** Valores con los que montarse en lugar de los del rol: lo que devolvió `onDraftChange` antes de desmontarse. */
  draft?: RoleFormValues;
  /** Recibe lo escrito en cada cambio, para quien quiera conservarlo si el formulario se desmonta. */
  onDraftChange?: (values: RoleFormValues) => void;
  onCancel: () => void;
  /** Tras guardar (la lista ya se invalidó). */
  onSaved?: (role: Role) => void;
}

/**
 * Formulario de rol de tenant (FE-05-002): crear (`POST /roles`) o editar nombre y descripción
 * (`PATCH /roles/{roleId}`). No edita permisos (FE-05-003). Nunca se muestra para un rol `system`
 * (regla 4) y el padre solo lo monta si el actor tiene `roles:create`/`roles:update` (solo UX: el
 * backend vuelve a autorizar). El tenant nunca viaja en el cuerpo: lo decide el backend por la sesión.
 */
export function RoleForm({ role = null, draft, onDraftChange, onCancel, onSaved }: RoleFormProps) {
  const headingId = useId();
  const isEdit = role !== null;
  const [values, setValues] = useState<RoleFormValues>(() => draft ?? emptyRoleFormValues(role));
  const [errors, setErrors] = useState<RoleFormErrors>({});
  const [formError, setFormError] = useState<ApiError | null>(null);
  const controls = useRef<Partial<Record<RoleFormField, HTMLInputElement | HTMLTextAreaElement | null>>>({});
  const mounted = useRef(true);
  const createRole = useCreateRole();
  const updateRole = useUpdateRole();
  const isSaving = createRole.isPending || updateRole.isPending;

  useEffect(() => {
    mounted.current = true;
    return () => {
      // Si la sesión cambia o se cierra el formulario con la petición en vuelo, su resultado se ignora.
      mounted.current = false;
    };
  }, []);

  if (role !== null && !isRoleMutable(role)) {
    return null;
  }

  const focusFirstError = (fieldErrors: RoleFormErrors) => {
    const field = ROLE_FORM_FIELDS.find((candidate) => fieldErrors[candidate] !== undefined);
    if (field) {
      controls.current[field]?.focus();
    }
  };

  const change = (field: RoleFormField, value: string) => {
    const next = { ...values, [field]: value };
    setValues(next);
    onDraftChange?.(next);
    setErrors((previous) => (previous[field] === undefined ? previous : { ...previous, [field]: undefined }));
  };

  const save = async (): Promise<Role | null> => {
    if (role === null) {
      return createRole.mutateAsync(toCreateInput(values));
    }
    const input = toUpdateInput(values, role);
    return input === null ? null : updateRole.mutateAsync({ role, input });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) {
      return;
    }
    setFormError(null);
    const clientErrors = validateRoleForm(values);
    setErrors(clientErrors);
    if (hasErrors(clientErrors)) {
      focusFirstError(clientErrors);
      return;
    }
    try {
      const saved = await save();
      if (!mounted.current) {
        return;
      }
      if (saved === null) {
        // Edición sin cambios: no hay nada que enviar.
        onCancel();
        return;
      }
      notify.success(isEdit ? 'Rol actualizado' : 'Rol creado', `«${saved.name}» se guardó.`);
      onSaved?.(saved);
    } catch (raw) {
      if (!mounted.current) {
        return;
      }
      const { fieldErrors, formError: general } = mapRoleServerError(toApiError(raw));
      setErrors(fieldErrors);
      setFormError(general);
      focusFirstError(fieldErrors);
    }
  };

  const title = isEdit ? `Editar rol «${role.name}»` : 'Nuevo rol';

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      <h2 id={headingId} className="text-base font-semibold">
        {title}
      </h2>
      {formError ? (
        <ErrorState
          title={isEdit ? 'No se pudo guardar el rol' : 'No se pudo crear el rol'}
          description={formError.message}
          requestId={formError.requestId}
        />
      ) : null}
      <form noValidate aria-labelledby={headingId} aria-busy={isSaving || undefined} className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <FormField
          label="Nombre"
          required
          description={`Entre 1 y ${ROLE_NAME_MAX_LENGTH} caracteres.`}
          error={errors.name}
        >
          {(control) => (
            <Input
              {...control}
              ref={(element) => {
                controls.current.name = element;
              }}
              name="name"
              autoComplete="off"
              value={values.name}
              onChange={(event) => change('name', event.target.value)}
            />
          )}
        </FormField>
        <FormField
          label="Descripción"
          description={`Opcional. ${values.description.trim().length}/${ROLE_DESCRIPTION_MAX_LENGTH} caracteres.`}
          error={errors.description}
        >
          {(control) => (
            <Textarea
              {...control}
              ref={(element) => {
                controls.current.description = element;
              }}
              name="description"
              rows={3}
              value={values.description}
              onChange={(event) => change('description', event.target.value)}
            />
          )}
        </FormField>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={isSaving}>
            Cancelar
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Crear rol'}
          </Button>
        </div>
      </form>
    </section>
  );
}
