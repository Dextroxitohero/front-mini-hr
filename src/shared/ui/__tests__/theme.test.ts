import {
  applyTheme,
  isThemePreference,
  resolveTheme,
  systemPrefersDark,
} from '@/shared/ui/theme';

describe('resolveTheme', () => {
  it('respeta una preferencia explícita aunque el sistema diga lo contrario', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('sigue al sistema cuando la preferencia es "system"', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
});

describe('isThemePreference', () => {
  it.each(['light', 'dark', 'system'])('acepta "%s"', (value) => {
    expect(isThemePreference(value)).toBe(true);
  });

  it.each([undefined, null, '', 'DARK', 'blue', 1])('rechaza %p', (value) => {
    expect(isThemePreference(value)).toBe(false);
  });
});

describe('systemPrefersDark', () => {
  it('devuelve false si matchMedia no está disponible', () => {
    expect(systemPrefersDark(undefined)).toBe(false);
    expect(systemPrefersDark({} as Pick<Window, 'matchMedia'>)).toBe(false);
  });

  it('consulta prefers-color-scheme: dark', () => {
    const matchMedia = jest.fn().mockReturnValue({ matches: true });

    expect(systemPrefersDark({ matchMedia } as unknown as Pick<Window, 'matchMedia'>)).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
  });
});

describe('applyTheme', () => {
  it('añade y quita la clase .dark y expone data-theme', () => {
    const root = document.createElement('html');

    applyTheme(root, 'dark');
    expect(root).toHaveClass('dark');
    expect(root.dataset.theme).toBe('dark');

    applyTheme(root, 'light');
    expect(root).not.toHaveClass('dark');
    expect(root.dataset.theme).toBe('light');
  });
});
