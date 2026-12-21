import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RoleEditPlaceholder } from '..';
import { MOCK_TENANT_ROLES } from '../mocks';

describe('RoleEditPlaceholder (stub de FE-05-002)', () => {
  it('no se muestra para un rol de sistema', () => {
    const { container } = render(<RoleEditPlaceholder role={MOCK_TENANT_ROLES[0]!} onClose={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('para un rol custom muestra el panel y Cerrar llama a onClose', async () => {
    const onClose = jest.fn();
    render(<RoleEditPlaceholder role={MOCK_TENANT_ROLES[3]!} onClose={onClose} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.getByRole('region', { name: 'Editar rol «Nómina»' })).toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
