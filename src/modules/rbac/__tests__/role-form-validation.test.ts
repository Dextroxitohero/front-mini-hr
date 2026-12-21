import { ApiError, type ApiErrorCode, type ErrorDetail } from '@/shared/api';
import { MOCK_TENANT_ROLES } from '../mocks';
import {
  ROLE_FORM_MESSAGES,
  emptyRoleFormValues,
  hasErrors,
  mapRoleServerError,
  toCreateInput,
  toUpdateInput,
  validateRoleForm,
} from '../components/role-form-validation';

const SUPERVISOR = MOCK_TENANT_ROLES[2]!;
const PAYROLL = MOCK_TENANT_ROLES[3]!;

function apiError(code: ApiErrorCode, details: ErrorDetail[] = [], status = 400) {
  return new ApiError({
    status,
    code,
    message: 'Mensaje seguro.',
    details,
    requestId: 'req-1',
    requestIdSource: 'body',
    clientRequestId: 'req-1',
  });
}

describe('validateRoleForm (criterio 1)', () => {
  it.each([
    ['vacío', '', ROLE_FORM_MESSAGES.nameRequired],
    ['solo espacios', '   \t ', ROLE_FORM_MESSAGES.nameRequired],
    ['81 caracteres', 'a'.repeat(81), ROLE_FORM_MESSAGES.nameTooLong],
  ])('name %s → error', (_case, name, message) => {
    expect(validateRoleForm({ name, description: '' })).toEqual({ name: message });
  });

  it('acepta 1 y 80 caracteres (recortando espacios) y descripción vacía u 500', () => {
    expect(validateRoleForm({ name: ' a ', description: '' })).toEqual({});
    expect(validateRoleForm({ name: `  ${'a'.repeat(80)}  `, description: 'd'.repeat(500) })).toEqual({});
    expect(hasErrors({})).toBe(false);
  });

  it('descripción de 501 → error', () => {
    const errors = validateRoleForm({ name: 'Ok', description: 'd'.repeat(501) });
    expect(errors).toEqual({ description: ROLE_FORM_MESSAGES.descriptionTooLong });
    expect(hasErrors(errors)).toBe(true);
  });
});

describe('cuerpos de POST y PATCH', () => {
  it('POST: recorta y omite la descripción vacía; nunca incluye tenantId ni permissionKeys', () => {
    expect(toCreateInput({ name: '  Ventas ', description: '   ' })).toEqual({ name: 'Ventas' });
    expect(toCreateInput({ name: 'Ventas', description: ' Equipo ' })).toEqual({ name: 'Ventas', description: 'Equipo' });
  });

  it('PATCH: solo los campos cambiados; sin cambios → null; descripción vaciada → ""', () => {
    expect(emptyRoleFormValues(PAYROLL)).toEqual({ name: 'Nómina', description: '' });
    expect(emptyRoleFormValues()).toEqual({ name: '', description: '' });
    expect(toUpdateInput({ name: ' Nómina ', description: '' }, PAYROLL)).toBeNull();
    expect(toUpdateInput({ name: 'Nómina central', description: '' }, PAYROLL)).toEqual({ name: 'Nómina central' });
    expect(toUpdateInput({ name: SUPERVISOR.name, description: '' }, SUPERVISOR)).toEqual({ description: '' });
  });
});

describe('mapRoleServerError (criterio 2)', () => {
  it('VALIDATION_FAILED: details por campo con mensajes propios (nunca el texto del servidor)', () => {
    const result = mapRoleServerError(
      apiError('VALIDATION_FAILED', [
        { field: 'name', issue: 'too_long' },
        { field: 'description', issue: 'too_long' },
      ]),
    );
    expect(result).toEqual({
      fieldErrors: { name: ROLE_FORM_MESSAGES.nameTooLong, description: ROLE_FORM_MESSAGES.descriptionTooLong },
      formError: null,
    });
  });

  it.each([
    ['required', ROLE_FORM_MESSAGES.nameRequired],
    ['duplicate', ROLE_FORM_MESSAGES.nameDuplicate],
    ['raro', ROLE_FORM_MESSAGES.nameInvalid],
    [undefined, ROLE_FORM_MESSAGES.nameInvalid],
  ])('name con issue %s', (issue, message) => {
    expect(mapRoleServerError(apiError('VALIDATION_FAILED', [{ field: 'name', issue }])).fieldErrors).toEqual({ name: message });
  });

  it('description con issue desconocido → mensaje genérico del campo; se queda el primer error por campo', () => {
    const result = mapRoleServerError(
      apiError('VALIDATION_FAILED', [
        { field: 'description', issue: 'format' },
        { field: 'description', issue: 'too_long' },
      ]),
    );
    expect(result.fieldErrors).toEqual({ description: ROLE_FORM_MESSAGES.descriptionInvalid });
  });

  it('VALIDATION_FAILED con campo desconocido o sin details → también error general', () => {
    const unknownField = apiError('VALIDATION_FAILED', [{ field: 'name', issue: 'required' }, { field: 'tenantId', issue: 'x' }]);
    expect(mapRoleServerError(unknownField)).toEqual({ fieldErrors: { name: ROLE_FORM_MESSAGES.nameRequired }, formError: unknownField });
    const empty = apiError('VALIDATION_FAILED');
    expect(mapRoleServerError(empty)).toEqual({ fieldErrors: {}, formError: empty });
  });

  it('CONFLICT → campo name (con o sin details); si apunta a otro campo → error general', () => {
    expect(mapRoleServerError(apiError('CONFLICT', [{ field: 'name', issue: 'duplicate' }], 409))).toEqual({
      fieldErrors: { name: ROLE_FORM_MESSAGES.nameDuplicate },
      formError: null,
    });
    expect(mapRoleServerError(apiError('CONFLICT', [], 409)).fieldErrors).toEqual({ name: ROLE_FORM_MESSAGES.nameDuplicate });
    const other = apiError('CONFLICT', [{ field: 'version', issue: 'stale' }], 409);
    expect(mapRoleServerError(other)).toEqual({ fieldErrors: {}, formError: other });
  });

  it.each(['RBAC_SYSTEM_ROLE_IMMUTABLE', 'FORBIDDEN', 'NOT_FOUND', 'INTERNAL_ERROR'] as const)('%s → error general', (code) => {
    const error = apiError(code);
    expect(mapRoleServerError(error)).toEqual({ fieldErrors: {}, formError: error });
  });
});
