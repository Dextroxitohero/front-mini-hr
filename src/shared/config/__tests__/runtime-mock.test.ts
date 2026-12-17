import { getPublicConfig } from '@/shared/config';

describe('getPublicConfig en Jest', () => {
  it('usa la configuración de prueba en lugar de import.meta.env', () => {
    expect(getPublicConfig()).toEqual({
      appEnv: 'development',
      apiBaseUrl: 'http://localhost:3000',
      apiOrigin: 'http://localhost:3000',
    });
  });
});
