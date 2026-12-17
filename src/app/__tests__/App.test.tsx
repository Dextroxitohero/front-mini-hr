import { screen } from '@testing-library/react';
import { App } from '@/app/App';
import { renderWithUser } from '@/test/render';

describe('App shell', () => {
  it('renderiza el encabezado principal "Mini HR"', () => {
    renderWithUser(<App />);

    expect(screen.getByRole('heading', { level: 1, name: 'Mini HR' })).toBeInTheDocument();
  });

  it('expone un único landmark <main>', () => {
    renderWithUser(<App />);

    expect(screen.getAllByRole('main')).toHaveLength(1);
  });
});
