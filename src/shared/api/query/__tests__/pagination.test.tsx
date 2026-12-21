import { useInfiniteQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { createQueryKeys, cursorQueryOptions, flattenPages, getNextCursor } from '@/shared/api/query';
import { createTestApi, renderHookWithQueryClient } from '@/shared/api/query/testing';
import { buildPage, mockErrorResponse, mockJsonResponse } from '@/shared/api/testing';

interface Row {
  id: string;
}

describe('getNextCursor (§6)', () => {
  it('devuelve nextCursor solo si hasMore y hay cursor', () => {
    expect(getNextCursor(buildPage([{ id: '1' }], { nextCursor: 'c2' }))).toBe('c2');
    expect(getNextCursor(buildPage([]))).toBeUndefined();
  });

  it('páginas incoherentes detienen la paginación', () => {
    expect(getNextCursor({ items: [], page: { limit: 20, nextCursor: 'c', hasMore: false } })).toBeUndefined();
    expect(getNextCursor({ items: [], page: { limit: 20, nextCursor: null, hasMore: true } })).toBeUndefined();
    expect(getNextCursor({ items: [], page: { limit: 20, nextCursor: '', hasMore: true } })).toBeUndefined();
  });

  it('flattenPages tolera data undefined', () => {
    expect(flattenPages<Row>(undefined)).toEqual([]);
  });
});

describe('cursorQueryOptions con useInfiniteQuery', () => {
  const rowKeys = createQueryKeys('test-rows');

  function setup(...responses: Parameters<typeof createTestApi>) {
    const testApi = createTestApi(...responses);
    const hook = renderHookWithQueryClient(() =>
      useInfiniteQuery(
        cursorQueryOptions({
          queryKey: rowKeys.list({}),
          limit: 2,
          fetchPage: async (pagination, { signal }) => (await testApi.api.getPage<Row>('/test-rows', pagination, { signal })).data,
        }),
      ),
    );
    return { ...testApi, ...hook };
  }

  it('pide la primera página sin cursor y la siguiente con el cursor opaco', async () => {
    const { result, calls } = setup(
      mockJsonResponse(buildPage([{ id: '1' }, { id: '2' }], { limit: 2, nextCursor: 'opaco==' })),
      mockJsonResponse(buildPage([{ id: '3' }], { limit: 2 })),
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls[0]!.url).toBe('https://gw.test/api/v1/test-rows?limit=2');
    expect(result.current.hasNextPage).toBe(true);

    await act(() => result.current.fetchNextPage());

    expect(calls[1]!.url).toBe('https://gw.test/api/v1/test-rows?limit=2&cursor=opaco%3D%3D');
    await waitFor(() => expect(flattenPages(result.current.data).map((r) => r.id)).toEqual(['1', '2', '3']));
    expect(result.current.hasNextPage).toBe(false);
  });

  it('respuesta de lista sin forma §6 → INVALID_RESPONSE', async () => {
    const { result } = setup(mockJsonResponse({ items: 'no' }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('error en la página siguiente conserva las páginas ya cargadas', async () => {
    const { result } = setup(
      mockJsonResponse(buildPage([{ id: '1' }], { nextCursor: 'c2' })),
      mockErrorResponse(400, 'VALIDATION_FAILED', { requestId: 'folio-400' }),
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.isFetchNextPageError).toBe(true));
    expect(result.current.error).toMatchObject({ code: 'VALIDATION_FAILED', requestId: 'folio-400' });
    expect(flattenPages(result.current.data).map((r) => r.id)).toEqual(['1']);
  });
});
