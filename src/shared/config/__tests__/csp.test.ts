import { buildContentSecurityPolicy } from '@/shared/config';

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(';').map((part) => {
      const [name = '', ...values] = part.trim().split(/\s+/);
      return [name, values];
    }),
  );
}

describe('buildContentSecurityPolicy', () => {
  it('no permite scripts inline, eval ni orígenes externos por defecto', () => {
    const policy = buildContentSecurityPolicy();
    const map = directives(policy);

    expect(map.get('script-src')).toEqual(["'self'"]);
    expect(map.get('object-src')).toEqual(["'none'"]);
    expect(map.get('base-uri')).toEqual(["'self'"]);
    expect(policy).not.toMatch(/unsafe-eval|\*/);
    // Inline solo se permite en estilos (inyección de <style> de Radix); nunca en scripts.
    expect(map.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(map.get('default-src')).toEqual(["'self'"]);
  });

  it('añade el origen del Gateway solo a connect-src, sin duplicados', () => {
    const map = directives(
      buildContentSecurityPolicy({ connectSrc: ['https://gateway.example.com', 'https://gateway.example.com'] }),
    );

    expect(map.get('connect-src')).toEqual(["'self'", 'https://gateway.example.com']);
    expect(map.get('script-src')).toEqual(["'self'"]);
  });
});
