/**
 * `meta` tipado de queries y mutaciones (se registra en TanStack Query vía `Register`).
 *
 * Toasts globales de error (`notify.error`, FE-01-013):
 * - Queries: **solo** si declaran `meta.errorToast` (título del toast). Por defecto la pantalla
 *   muestra su propio `ErrorState`; así no se duplica el error.
 * - Mutaciones: toast por defecto con título genérico; `meta.errorToast` cambia el título y
 *   `false` lo desactiva (p. ej. formularios que muestran `details` campo a campo).
 * Nunca hay toast para `UNAUTHENTICATED` (lo gestiona la sesión) ni para `ABORTED`.
 */
export type ApiQueryMeta = {
  errorToast?: string;
};

export type ApiMutationMeta = {
  errorToast?: string | false;
};

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: ApiQueryMeta;
    mutationMeta: ApiMutationMeta;
  }
}

export const DEFAULT_MUTATION_ERROR_TITLE = 'No se pudo completar la operación';
