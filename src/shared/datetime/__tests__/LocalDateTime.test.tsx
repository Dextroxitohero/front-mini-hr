import { render, screen } from '@testing-library/react';
import { LocalDateTime } from '@/shared/datetime';

describe('<LocalDateTime />', () => {
  it('renderiza un <time> con el instante UTC original en dateTime', () => {
    render(
      <LocalDateTime
        instant="2026-12-16T18:30:00.000Z"
        timeZone="America/Mexico_City"
        locale="en-GB"
        dateStyle="short"
        timeStyle="short"
      />,
    );

    const time = screen.getByText('16/12/2026, 12:30');
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute('dateTime', '2026-12-16T18:30:00.000Z');
  });

  it('muestra el fallback si la zona es inválida, sin romper la UI', () => {
    render(<LocalDateTime instant="2026-12-16T18:30:00.000Z" timeZone="CST" fallback="Sin fecha" />);

    expect(screen.getByText('Sin fecha')).toBeInTheDocument();
  });
});
