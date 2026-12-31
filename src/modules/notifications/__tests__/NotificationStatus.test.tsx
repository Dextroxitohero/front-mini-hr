import { render } from '@testing-library/react';
import { NotificationStatus } from '..';

function show(status: unknown, retryable?: boolean) {
  const { container } = render(<NotificationStatus status={status as string} retryable={retryable} />);
  const icon = container.querySelector('svg');
  return { text: container.textContent, icon };
}

describe('NotificationStatus', () => {
  it.each([
    ['queued', false, 'En cola'],
    ['sent', false, 'Enviado'],
    ['delivered', false, 'Entregado'],
    ['failed', false, 'Fallido'],
    ['failed', undefined, 'Fallido'],
    ['failed', true, 'Fallido · reintentable'],
  ])('%s (retryable: %s) → «%s», con icono decorativo', (status, retryable, label) => {
    const { text, icon } = show(status, retryable);
    expect(text).toBe(label);
    expect(icon).toHaveAttribute('aria-hidden', 'true');
  });

  it.each(['queued', 'sent', 'delivered'])('%s ignora retryable, que solo vale con failed', (status) => {
    expect(show(status, true).text).toBe(show(status, false).text);
  });

  it.each(['bounced', '', 'FAILED', 'constructor', '__proto__', null, undefined, 7])('estado desconocido (%p) → «Desconocido»', (status) => {
    expect(show(status, true).text).toBe('Desconocido');
  });

  it('cada estado tiene un icono distinto: no depende solo del color', () => {
    const icons = [
      show('queued'),
      show('sent'),
      show('delivered'),
      show('failed'),
      show('failed', true),
      show('otro'),
    ].map(({ icon }) => icon!.innerHTML);
    expect(new Set(icons).size).toBe(icons.length);
  });
});
