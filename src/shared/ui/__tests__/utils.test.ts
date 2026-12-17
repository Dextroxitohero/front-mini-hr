import { cn } from '@/shared/ui/lib/utils';

describe('cn', () => {
  it('combina clases condicionales', () => {
    const disabled = false;
    expect(cn('px-2', disabled && 'opacity-50', 'py-1')).toBe('px-2 py-1');
  });

  it('resuelve conflictos de Tailwind dejando la última utilidad', () => {
    expect(cn('px-2 text-sm', 'px-4')).toBe('text-sm px-4');
  });
});
