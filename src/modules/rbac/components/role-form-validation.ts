import type { ApiError } from '@/shared/api';
import { ROLE_DESCRIPTION_MAX_LENGTH, ROLE_NAME_MAX_LENGTH, type Role, type RoleCreateInput, type RoleUpdateInput } from '../api/types';

/** Valores del formulario de rol de tenant (FE-05-002). */
export interface RoleFormValues {
  name: string;
  description: string;
}

export type RoleFormField = keyof RoleFormValues;

export type RoleFormErrors = Partial<Record<RoleFormField, string>>;

/** Orden de los campos en pantalla: se enfoca el primero con error. */
export const ROLE_FORM_FIELDS: readonly RoleFormField[] = ['name', 'description'];

export const ROLE_FORM_MESSAGES = {
  nameRequired: 'El nombre es obligatorio y no puede contener solo espacios.',
  nameTooLong: `El nombre no puede superar ${ROLE_NAME_MAX_LENGTH} caracteres.`,
  nameDuplicate: 'Ya existe un rol con ese nombre.',
  nameInvalid: 'El nombre no es válido.',
  descriptionTooLong: `La descripción no puede superar ${ROLE_DESCRIPTION_MAX_LENGTH} caracteres.`,
  descriptionInvalid: 'La descripción no es válida.',
} as const;

export function emptyRoleFormValues(role?: Role | null): RoleFormValues {
  return { name: role?.name ?? '', description: role?.description ?? '' };
}

/**
 * Validación de cliente (criterio 1): `name` obligatorio, 1–80 caracteres tras recortar espacios (no
 * vale solo espacios); `description` opcional, ≤ 500. Es solo UX: el backend vuelve a validar.
 */
export function validateRoleForm(values: RoleFormValues): RoleFormErrors {
  const errors: RoleFormErrors = {};
  const name = values.name.trim();
  if (name.length === 0) {
    errors.name = ROLE_FORM_MESSAGES.nameRequired;
  } else if (name.length > ROLE_NAME_MAX_LENGTH) {
    errors.name = ROLE_FORM_MESSAGES.nameTooLong;
  }
  if (values.description.trim().length > ROLE_DESCRIPTION_MAX_LENGTH) {
    errors.description = ROLE_FORM_MESSAGES.descriptionTooLong;
  }
  return errors;
}

export function hasErrors(errors: RoleFormErrors): boolean {
  return ROLE_FORM_FIELDS.some((field) => errors[field] !== undefined);
}

/** Cuerpo de `POST /roles`: nombre recortado; descripción vacía se omite. Sin `permissionKeys` (FE-05-003). */
export function toCreateInput(values: RoleFormValues): RoleCreateInput {
  const description = values.description.trim();
  return { name: values.name.trim(), ...(description ? { description } : {}) };
}

/**
 * Cuerpo de `PATCH /roles/{roleId}` con **solo los campos cambiados** (descripción vacía = borrarla).
 * `null` si no hay cambios: no se envía nada.
 */
export function toUpdateInput(values: RoleFormValues, role: Role): RoleUpdateInput | null {
  const input: RoleUpdateInput = {};
  const name = values.name.trim();
  const description = values.description.trim();
  if (name !== role.name) {
    input.name = name;
  }
  if (description !== (role.description ?? '')) {
    input.description = description;
  }
  return Object.keys(input).length > 0 ? input : null;
}

function isFormField(field: string | undefined): field is RoleFormField {
  return field === 'name' || field === 'description';
}

function messageForIssue(field: RoleFormField, issue: string | undefined): string {
  if (field === 'name') {
    switch (issue) {
      case 'required':
        return ROLE_FORM_MESSAGES.nameRequired;
      case 'too_long':
        return ROLE_FORM_MESSAGES.nameTooLong;
      case 'duplicate':
        return ROLE_FORM_MESSAGES.nameDuplicate;
      default:
        return ROLE_FORM_MESSAGES.nameInvalid;
    }
  }
  return issue === 'too_long' ? ROLE_FORM_MESSAGES.descriptionTooLong : ROLE_FORM_MESSAGES.descriptionInvalid;
}

export interface RoleServerErrorMapping {
  /** Errores asignados a un campo del formulario (criterio 2). */
  fieldErrors: RoleFormErrors;
  /** Error que no corresponde a un campo: se muestra con su mensaje seguro y folio. */
  formError: ApiError | null;
}

/**
 * Traduce el envelope §5 de `POST`/`PATCH /roles` a errores del formulario. Se decide por `code`, nunca
 * por `message`, y nunca se muestra el texto de `details` (se usan mensajes propios por `issue`):
 * - `VALIDATION_FAILED`: cada `details[].field` conocido (`name`, `description`) va a su campo; si queda
 *   algún detalle sin campo conocido (o no hay detalles) también se muestra el error general.
 * - `CONFLICT`: nombre duplicado en el tenant (§11.2) → campo `name`, salvo que `details` apunte a otro campo.
 * - Cualquier otro código (`RBAC_SYSTEM_ROLE_IMMUTABLE`, `FORBIDDEN`, `NOT_FOUND`, `5xx`…) → error general.
 */
export function mapRoleServerError(error: ApiError): RoleServerErrorMapping {
  if (error.code === 'VALIDATION_FAILED') {
    const fieldErrors: RoleFormErrors = {};
    let unmapped = error.details.length === 0;
    for (const detail of error.details) {
      if (isFormField(detail.field)) {
        fieldErrors[detail.field] ??= messageForIssue(detail.field, detail.issue);
      } else {
        unmapped = true;
      }
    }
    return { fieldErrors, formError: unmapped ? error : null };
  }
  if (error.code === 'CONFLICT') {
    const otherField = error.details.some((detail) => detail.field !== undefined && detail.field !== 'name');
    return otherField
      ? { fieldErrors: {}, formError: error }
      : { fieldErrors: { name: ROLE_FORM_MESSAGES.nameDuplicate }, formError: null };
  }
  return { fieldErrors: {}, formError: error };
}
