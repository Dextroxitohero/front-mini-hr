import { ApiError, isApiError, safeMessageFor } from '../errors';
import { generateRequestId } from '../request-id';

/**
 * Normaliza cualquier error de una query/mutación a `ApiError` (FE-01-007).
 *
 * - Un `ApiError` se devuelve tal cual (mensaje ya seguro, folio `requestId` real).
 * - Cualquier otro valor (p. ej. `UnsafeApiPathError`, un `throw` en el `queryFn`) es un error del
 *   propio cliente: se convierte en `INTERNAL_ERROR` con mensaje genérico seguro, `status` 0 y un
 *   folio generado localmente (`requestIdSource: 'client'`). Su texto nunca llega a la UI; el valor
 *   original queda solo en `cause` para depuración.
 */
export function toApiError(error: unknown): ApiError {
  if (isApiError(error)) {
    return error;
  }
  const requestId = generateRequestId();
  return new ApiError({
    status: 0,
    code: 'INTERNAL_ERROR',
    message: safeMessageFor('INTERNAL_ERROR'),
    requestId,
    requestIdSource: 'client',
    clientRequestId: requestId,
    isClientError: true,
    cause: error,
  });
}

/** `true` si el error es una sesión inválida/ausente (401 `UNAUTHENTICATED`, §5). */
export function isUnauthenticatedError(error: ApiError): boolean {
  return error.status === 401 || error.code === 'UNAUTHENTICATED';
}
