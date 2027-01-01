import { civilDateInZone } from '@/shared/datetime';
import { auditSearch, parseAuditFilters, readAuditSearch, type AuditFilterValues } from '../hooks/audit-filters';

const MX = 'America/Mexico_City';
/** En México todavía es 31 de diciembre. */
const NOW = '2027-01-01T03:00:00.000Z';
const parse = (raw: AuditFilterValues, timeZone = MX) => parseAuditFilters(raw, timeZone, civilDateInZone(NOW, timeZone));

describe('periodo', () => {
  it('sin fechas no envía from ni to', () => {
    expect(parse({})).toEqual({ values: {}, issues: {}, params: {}, period: null });
  });

  it.each([
    [MX, '2026-12-01T06:00:00.000Z', '2026-12-16T06:00:00.000Z'],
    ['UTC', '2026-12-01T00:00:00.000Z', '2026-12-16T00:00:00.000Z'],
    ['Pacific/Kiritimati', '2026-11-30T10:00:00.000Z', '2026-12-15T10:00:00.000Z'],
    ['Pacific/Pago_Pago', '2026-12-01T11:00:00.000Z', '2026-12-16T11:00:00.000Z'],
  ])('en %s, días completos de la zona', (timeZone, from, to) => {
    expect(parse({ from: '2026-12-01', to: '2026-12-15' }, timeZone).params).toEqual({ from, to });
  });

  it('un solo día', () => {
    expect(parse({ from: '2026-12-01', to: '2026-12-01' }, 'UTC').params).toEqual({
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-02T00:00:00.000Z',
    });
  });

  it('cambio de horario: días de 25 y de 23 horas, y uno que empieza a la 01:00', () => {
    expect(parse({ from: '2026-11-01', to: '2026-11-01' }, 'America/New_York').params).toEqual({
      from: '2026-11-01T04:00:00.000Z',
      to: '2026-11-02T05:00:00.000Z',
    });
    expect(parse({ from: '2026-03-08', to: '2026-03-08' }, 'America/New_York').params).toEqual({
      from: '2026-03-08T05:00:00.000Z',
      to: '2026-03-09T04:00:00.000Z',
    });
    // En La Habana el reloj pasa de las 23:59 a la 01:00: vale como inicio y como fin exclusivo del día anterior.
    expect(parse({ from: '2026-03-08', to: '2026-03-08' }, 'America/Havana').params.from).toBe('2026-03-08T05:00:00.000Z');
    expect(parse({ from: '2026-03-07', to: '2026-03-07' }, 'America/Havana').params.to).toBe('2026-03-08T05:00:00.000Z');
  });

  it('con un solo extremo completa el otro: hasta hoy en la zona, o 30 días', () => {
    expect(parse({ from: '2026-12-20' }).period).toEqual({ firstDay: '2026-12-20', lastDay: '2026-12-31' });
    expect(parse({ from: '2026-12-20' }, 'UTC').period).toEqual({ firstDay: '2026-12-20', lastDay: '2027-01-01' });
    expect(parse({ to: '2026-06-30' }).period).toEqual({ firstDay: '2026-06-01', lastDay: '2026-06-30' });
  });

  it('366 días valen; 367 no', () => {
    // 366 días exactos entre los dos instantes: el máximo de §13.2.
    expect(parse({ from: '2026-01-01', to: '2027-01-01' })).toMatchObject({
      issues: {},
      params: { from: '2026-01-01T06:00:00.000Z', to: '2027-01-02T06:00:00.000Z' },
    });
    const { values, params, issues } = parse({ from: '2026-01-01', to: '2027-01-02', outcome: 'denied' });
    expect(values).toEqual({ outcome: 'denied' });
    expect(params).toEqual({ outcome: 'denied' });
    expect(issues).toEqual({ from: expect.stringContaining('366'), to: expect.stringContaining('366') });
  });

  it('el máximo se mide entre instantes, como en el servidor: 366 días con dos cambios a invierno lo superan en una hora', () => {
    const range = { from: '2027-11-07', to: '2028-11-06' };
    expect(parse(range, 'UTC').issues).toEqual({});
    expect(Object.keys(parse(range, 'America/New_York').issues)).toEqual(['from', 'to']);
  });

  it.each([
    ['from posterior a to', { from: '2026-12-02', to: '2026-12-01' }, ['from', 'to']],
    ['from en el futuro, sin to', { from: '2027-01-01' }, ['from']],
    ['from de hace más de 366 días, sin to', { from: '2025-01-01' }, ['from']],
    ['from imposible', { from: '2026-02-30' }, ['from']],
    ['to con hora', { to: '2026-12-01T00:00:00Z' }, ['to']],
    ['año fuera de rango', { from: '0999-01-01', to: '9999-12-31' }, ['from', 'to']],
  ])('%s: se ignora', (_label, raw, invalid) => {
    const { params, period, issues } = parse(raw);
    expect(params).toEqual({});
    expect(period).toBeNull();
    expect(Object.keys(issues)).toEqual(invalid);
  });

  it('un extremo mal escrito no invalida el otro', () => {
    const { values, issues, period } = parse({ from: 'ayer', to: '2026-12-30' });
    expect(values).toEqual({ to: '2026-12-30' });
    expect(Object.keys(issues)).toEqual(['from']);
    expect(period).toEqual({ firstDay: '2026-12-01', lastDay: '2026-12-30' });
  });
});

describe('demás filtros', () => {
  it('valida ids y catálogos; recorta espacios y lo vacío cuenta como ausente', () => {
    expect(parse({ actorId: ' usr-1 ', resourceId: '  ', action: 'role.create', resourceType: 'role', outcome: 'succeeded' })).toMatchObject({
      values: { actorId: 'usr-1', action: 'role.create', resourceType: 'role', outcome: 'succeeded' },
      issues: {},
    });
    const invalid = parse({ actorId: 'a\u0007b', resourceId: 'x'.repeat(258), action: 'constructor', resourceType: 'x', outcome: 'x' });
    expect(invalid.params).toEqual({});
    expect(Object.keys(invalid.issues)).toEqual(['actorId', 'resourceType', 'resourceId', 'action', 'outcome']);
    expect(parse({ actorId: 'x'.repeat(128), resourceId: 'x'.repeat(257) }).issues).toEqual({});
    expect(parse({ actorId: 'x'.repeat(129) }).issues).toEqual({ actorId: expect.stringContaining('128') });
  });

  it('la URL solo lleva los filtros conocidos, y un tenantId se ignora', () => {
    expect(readAuditSearch(new URLSearchParams('tenantId=t&cursor=c&actorId=a%2Fb&outcome='))).toEqual({ actorId: 'a/b' });
    expect(auditSearch({ outcome: 'denied', actorId: 'a/b' })).toBe('?actorId=a%2Fb&outcome=denied');
    expect(auditSearch({})).toBe('');
  });
});
