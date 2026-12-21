/**
 * Convención de query keys por recurso: `[recurso, 'list', params]` y `[recurso, 'detail', id]`.
 * Permite invalidar todo un recurso (`keys.all`), solo sus listas (`keys.lists()`) o un detalle.
 *
 * ```ts
 * const userKeys = createQueryKeys('users');
 * useQuery({ queryKey: userKeys.detail(id), queryFn: ... });
 * queryClient.invalidateQueries({ queryKey: userKeys.lists() });
 * ```
 *
 * Aislamiento: la app usa un QueryClient distinto por identidad (usuario + tenant + ámbito) y remonta el
 * subárbol al cambiarla (`SessionScopedQueryProvider` en `src/app/providers`), así que las keys no
 * necesitan incluir el tenant: dos identidades nunca comparten caché. Los `params` deben ser serializables (sin funciones).
 */
export function createQueryKeys<const Resource extends string>(resource: Resource) {
  const all = [resource] as const;
  return {
    all,
    lists: () => [resource, 'list'] as const,
    list: <const Params extends Readonly<Record<string, unknown>>>(params: Params) =>
      [resource, 'list', params] as const,
    details: () => [resource, 'detail'] as const,
    detail: (id: string) => [resource, 'detail', id] as const,
  };
}

export type QueryKeyFactory<Resource extends string> = ReturnType<typeof createQueryKeys<Resource>>;
