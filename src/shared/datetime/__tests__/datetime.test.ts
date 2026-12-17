import {
  InvalidDateValueError,
  civilDateInZone,
  formatCivilDate,
  formatCivilTime,
  formatInstant,
  isCivilDate,
  isCivilTime,
  isValidTimeZone,
  parseInstant,
  toInstant,
} from '@/shared/datetime';

describe('isValidTimeZone', () => {
  it.each(['America/Mexico_City', 'America/Tijuana', 'America/Cancun', 'UTC'])('acepta %s', (tz) => {
    expect(isValidTimeZone(tz)).toBe(true);
  });

  it.each(['', 'Mars/Olympus', '+06:00', '-06:00', 'CST', 'EST5EDT', 'Etc/GMT+6', 'america/mexico_city', undefined, 7])('rechaza %p', (tz) => {
    expect(isValidTimeZone(tz)).toBe(false);
  });
});

describe('parseInstant / toInstant', () => {
  it('acepta instantes UTC con Z y conserva el valor', () => {
    expect(toInstant(parseInstant('2026-12-16T18:30:00.000Z'))).toBe('2026-12-16T18:30:00.000Z');
    expect(toInstant(parseInstant('2026-12-16T18:30:00Z'))).toBe('2026-12-16T18:30:00.000Z');
  });

  it.each([
    '2026-12-16T18:30:00',
    '2026-12-16T18:30:00-06:00',
    '2026-12-16',
    '2026-02-30T10:00:00.000Z',
    'mañana',
    '',
  ])('rechaza %p', (value) => {
    expect(() => parseInstant(value)).toThrow(InvalidDateValueError);
  });

  it('toInstant rechaza Date inválidas', () => {
    expect(() => toInstant(new Date('x'))).toThrow(InvalidDateValueError);
  });
});

describe('formatInstant', () => {
  const instant = '2026-12-16T18:30:00.000Z';

  it('presenta el mismo instante en distintas zonas IANA', () => {
    // CDMX: UTC-6 todo el año (sin horario de verano desde 2022). Tijuana: UTC-8 en diciembre.
    expect(formatInstant(instant, 'America/Mexico_City', { dateStyle: 'short', timeStyle: 'short', locale: 'en-GB' })).toBe(
      '16/12/2026, 12:30',
    );
    expect(formatInstant(instant, 'America/Tijuana', { dateStyle: 'short', timeStyle: 'short', locale: 'en-GB' })).toBe(
      '16/12/2026, 10:30',
    );
  });

  it('no depende de la zona del host', () => {
    const a = formatInstant(instant, 'UTC', { locale: 'en-GB', dateStyle: 'short', timeStyle: 'short' });
    expect(a).toBe('16/12/2026, 18:30');
  });

  it('lanza con zona u instante inválidos', () => {
    expect(() => formatInstant(instant, '+06:00')).toThrow(InvalidDateValueError);
    expect(() => formatInstant('2026-12-16 18:30', 'UTC')).toThrow(InvalidDateValueError);
  });
});

describe('civilDateInZone', () => {
  it('calcula la fecha local, que puede ser el día anterior al de UTC', () => {
    expect(civilDateInZone('2026-12-17T03:00:00.000Z', 'UTC')).toBe('2026-12-17');
    expect(civilDateInZone('2026-12-17T03:00:00.000Z', 'America/Mexico_City')).toBe('2026-12-16');
  });
});

describe('fechas y horas civiles', () => {
  it('valida fechas civiles reales', () => {
    expect(isCivilDate('2024-02-29')).toBe(true);
    expect(isCivilDate('2026-02-29')).toBe(false);
    expect(isCivilDate('2026-13-01')).toBe(false);
    expect(isCivilDate('2026-1-01')).toBe(false);
  });

  it('formatea una fecha civil sin corrimiento de día', () => {
    expect(formatCivilDate('2026-01-01', { locale: 'en-GB', dateStyle: 'short' })).toBe('01/01/2026');
    expect(() => formatCivilDate('2026-02-30')).toThrow(InvalidDateValueError);
  });

  it('valida y formatea horas civiles', () => {
    expect(isCivilTime('08:00')).toBe(true);
    expect(isCivilTime('23:59:59')).toBe(true);
    expect(isCivilTime('24:00')).toBe(false);
    expect(isCivilTime('8:00')).toBe(false);
    expect(formatCivilTime('08:05', { locale: 'en-GB' })).toBe('08:05');
    expect(formatCivilTime('17:45:30', { locale: 'en-GB' })).toBe('17:45:30');
    expect(() => formatCivilTime('25:00')).toThrow(InvalidDateValueError);
  });
});
