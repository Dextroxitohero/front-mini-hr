import { screen } from '@testing-library/react';
import { Button } from '@/shared/ui/components/button';
import { renderWithUser } from '@/test/render';

describe('Button (shadcn/ui)', () => {
  it('es accesible por rol y dispara onClick', async () => {
    const onClick = jest.fn();
    const { user } = renderWithUser(<Button onClick={onClick}>Guardar</Button>);

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('no dispara onClick cuando está deshabilitado', async () => {
    const onClick = jest.fn();
    const { user } = renderWithUser(
      <Button disabled onClick={onClick}>
        Guardar
      </Button>,
    );

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(onClick).not.toHaveBeenCalled();
  });

  it('aplica la variante y permite asChild para renderizar un enlace', () => {
    renderWithUser(
      <Button asChild variant="outline">
        <a href="/ayuda">Ayuda</a>
      </Button>,
    );

    const link = screen.getByRole('link', { name: 'Ayuda' });
    expect(link).toHaveAttribute('data-variant', 'outline');
  });
});
