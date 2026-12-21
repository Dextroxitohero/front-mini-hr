import { QueryClient } from '@tanstack/react-query';
import { createQueryKeys } from '@/shared/api/query';

describe('createQueryKeys', () => {
  const userKeys = createQueryKeys('users');

  it('genera keys jerárquicas por recurso', () => {
    expect(userKeys.all).toEqual(['users']);
    expect(userKeys.lists()).toEqual(['users', 'list']);
    expect(userKeys.list({ sort: '-createdAt' })).toEqual(['users', 'list', { sort: '-createdAt' }]);
    expect(userKeys.details()).toEqual(['users', 'detail']);
    expect(userKeys.detail('u-1')).toEqual(['users', 'detail', 'u-1']);
  });

  it('invalidar lists() no toca los detalles ni otros recursos', async () => {
    const client = new QueryClient();
    const roleKeys = createQueryKeys('roles');
    client.setQueryData(userKeys.list({ q: 'a' }), []);
    client.setQueryData(userKeys.detail('u-1'), { id: 'u-1' });
    client.setQueryData(roleKeys.list({}), []);

    await client.invalidateQueries({ queryKey: userKeys.lists() });

    expect(client.getQueryState(userKeys.list({ q: 'a' }))?.isInvalidated).toBe(true);
    expect(client.getQueryState(userKeys.detail('u-1'))?.isInvalidated).toBe(false);
    expect(client.getQueryState(roleKeys.list({}))?.isInvalidated).toBe(false);
    client.clear();
  });
});
