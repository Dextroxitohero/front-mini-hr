import { infiniteQueryOptions, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import type { PaginatedResponse, PaginationParams } from '../contract';

/**
 * Siguiente cursor de una página §6. Solo continúa si `hasMore` es `true` **y** hay `nextCursor`;
 * una página incoherente (`hasMore: false` con cursor, o `true` sin cursor) detiene la paginación
 * en vez de pedir páginas inventadas. El cursor es opaco: nunca se decodifica ni se construye.
 */
export function getNextCursor<T>(lastPage: PaginatedResponse<T>): string | undefined {
  const { hasMore, nextCursor } = lastPage.page;
  return hasMore && typeof nextCursor === 'string' && nextCursor.length > 0 ? nextCursor : undefined;
}

export interface CursorQueryOptionsInit<T, TKey extends QueryKey> {
  queryKey: TKey;
  /** Pide una página; `cursor` es undefined en la primera. Usa `apiClient.getPage(...)`. */
  fetchPage: (
    pagination: Pick<PaginationParams, 'cursor' | 'limit'>,
    context: { signal: AbortSignal },
  ) => Promise<PaginatedResponse<T>>;
  limit?: number;
}

/**
 * Opciones para `useInfiniteQuery` con paginación por cursor (contracts/API.md §6).
 *
 * ```ts
 * useInfiniteQuery(cursorQueryOptions({
 *   queryKey: userKeys.list({ sort: '-createdAt' }),
 *   fetchPage: async (p, { signal }) => (await apiClient.getPage<User>('/users', p, { signal })).data,
 * }));
 * ```
 */
export function cursorQueryOptions<T, TKey extends QueryKey>({ queryKey, fetchPage, limit }: CursorQueryOptionsInit<T, TKey>) {
  return infiniteQueryOptions({
    queryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      fetchPage({ ...(pageParam !== undefined ? { cursor: pageParam } : {}), ...(limit !== undefined ? { limit } : {}) }, { signal }),
    getNextPageParam: (lastPage: PaginatedResponse<T>) => getNextCursor(lastPage),
  });
}

/** Aplana las páginas cargadas en una sola lista de ítems. */
export function flattenPages<T>(data: InfiniteData<PaginatedResponse<T>> | undefined): T[] {
  return data ? data.pages.flatMap((page) => page.items) : [];
}
