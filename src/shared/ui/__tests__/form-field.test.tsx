import { screen } from '@testing-library/react';
import { Input } from '@/shared/ui/components/input';
import { FormField } from '@/shared/ui/form';
import { renderWithUser } from '@/test/render';

describe('FormField', () => {
  it('asocia etiqueta, descripción y error al control', () => {
    renderWithUser(
      <FormField label="Correo" description="Usaremos este correo para avisos." error="Formato inválido" required>
        {(control) => <Input type="email" {...control} />}
      </FormField>,
    );

    const input = screen.getByLabelText(/Correo/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAccessibleDescription('Usaremos este correo para avisos. Formato inválido');
  });

  it('sin error ni descripción no añade atributos ARIA vacíos', () => {
    renderWithUser(<FormField label="Nombre">{(control) => <Input {...control} />}</FormField>);

    const input = screen.getByLabelText('Nombre');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-required');
  });

  it('el control es editable a través de su etiqueta', async () => {
    const { user } = renderWithUser(<FormField label="Puesto">{(control) => <Input {...control} />}</FormField>);

    await user.type(screen.getByLabelText('Puesto'), 'Analista');

    expect(screen.getByLabelText('Puesto')).toHaveValue('Analista');
  });
});
