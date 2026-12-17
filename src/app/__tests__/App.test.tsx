import { render, screen } from '@testing-library/react';
import { App } from '@/app/App';

describe('App shell', () => {
  it('renderiza el encabezado principal "Mini HR"', () => {
    render(<App />);

    const heading = screen.getByRole('heading', { level: 1, name: 'Mini HR' });
    expect(heading).toBeTruthy();
  });

  it('expone un landmark <main>', () => {
    render(<App />);

    expect(screen.getByRole('main')).toBeTruthy();
  });
});
