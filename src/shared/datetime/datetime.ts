/**
 * Fechas y zonas horarias según contracts/API.md §7 (borrador v0):
 * - Instante: ISO-8601 en UTC con sufijo Z, p. ej. "2026-12-16T18:30:00.000Z".
 * - Fecha civil: "YYYY-MM-DD", sin zona.
 * - Hora civil: "HH:mm" o "HH:mm:ss", sin zona.
 * - Zona: identificador IANA ("America/Mexico_City"); nunca offsets ni abreviaturas.
 */

export type IsoInstant = string;
export type CivilDate = string;
export type CivilTime = string;
export type IanaTimeZone = string;

export const DEFAULT_LOCALE = 'es-MX';

const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const CIVIL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const IANA_NAME_PATTERN = /^[A-Z][A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+$/;
const CIVIL_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

export class InvalidDateValueError extends Error {
  constructor(kind: string, value: unknown) {
    super(`Valor de ${kind} inválido: ${JSON.stringify(value)}`);
    this.name = 'InvalidDateValueError';
  }
}

/** true solo para identificadores IANA que el motor Intl reconoce (no offsets como "+06:00"). */
export function isValidTimeZone(timeZone: unknown): timeZone is IanaTimeZone {
  if (typeof timeZone !== 'string' || timeZone.length === 0) {
    return false;
  }
  // Intl también acepta offsets ("+06:00"), abreviaturas heredadas ("CST", "EST5EDT") y
  // "Etc/GMT+6"; el contrato solo admite identificadores Área/Ubicación (más "UTC").
  if (timeZone !== 'UTC' && (!IANA_NAME_PATTERN.test(timeZone) || timeZone.startsWith('Etc/'))) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Convierte un instante ISO-8601 UTC ("...Z") en Date. Rechaza cadenas sin Z o con offset. */
export function parseInstant(value: unknown): Date {
  if (typeof value !== 'string' || !INSTANT_PATTERN.test(value)) {
    throw new InvalidDateValueError('instante UTC', value);
  }
  const date = new Date(value);
  // Detecta fechas imposibles como 2026-02-30 que Date normaliza al mes siguiente.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19) !== value.slice(0, 19)) {
    throw new InvalidDateValueError('instante UTC', value);
  }
  return date;
}

/** Serializa un Date como instante del contrato (UTC, milisegundos, sufijo Z). */
export function toInstant(date: Date): IsoInstant {
  if (Number.isNaN(date.getTime())) {
    throw new InvalidDateValueError('instante UTC', date);
  }
  return date.toISOString();
}

export function isCivilDate(value: unknown): value is CivilDate {
  if (typeof value !== 'string') {
    return false;
  }
  const match = CIVIL_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isCivilTime(value: unknown): value is CivilTime {
  return typeof value === 'string' && CIVIL_TIME_PATTERN.test(value);
}

function assertTimeZone(timeZone: unknown): asserts timeZone is IanaTimeZone {
  if (!isValidTimeZone(timeZone)) {
    throw new InvalidDateValueError('zona IANA', timeZone);
  }
}

export interface FormatOptions {
  locale?: string;
  dateStyle?: Intl.DateTimeFormatOptions['dateStyle'];
  timeStyle?: Intl.DateTimeFormatOptions['timeStyle'];
}

/** Presenta un instante UTC en la zona IANA indicada (por defecto fecha y hora cortas, es-MX). */
export function formatInstant(
  instant: IsoInstant,
  timeZone: IanaTimeZone,
  { locale = DEFAULT_LOCALE, dateStyle = 'medium', timeStyle = 'short' }: FormatOptions = {},
): string {
  assertTimeZone(timeZone);
  return new Intl.DateTimeFormat(locale, { timeZone, dateStyle, timeStyle }).format(parseInstant(instant));
}

/** Fecha civil del instante en la zona dada ("YYYY-MM-DD"), p. ej. para agrupar por jornada local. */
export function civilDateInZone(instant: IsoInstant, timeZone: IanaTimeZone): CivilDate {
  assertTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(parseInstant(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Presenta una fecha civil sin aplicar zona (evita el corrimiento de día de new Date('YYYY-MM-DD')). */
export function formatCivilDate(
  value: CivilDate,
  { locale = DEFAULT_LOCALE, dateStyle = 'medium' }: Pick<FormatOptions, 'locale' | 'dateStyle'> = {},
): string {
  if (!isCivilDate(value)) {
    throw new InvalidDateValueError('fecha civil', value);
  }
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Presenta una hora civil ("HH:mm[:ss]") en el formato del locale, sin zona. */
export function formatCivilTime(value: CivilTime, { locale = DEFAULT_LOCALE }: Pick<FormatOptions, 'locale'> = {}): string {
  const match = typeof value === 'string' ? CIVIL_TIME_PATTERN.exec(value) : null;
  if (!match) {
    throw new InvalidDateValueError('hora civil', value);
  }
  const [, h, min, s] = match;
  const date = new Date(Date.UTC(1970, 0, 1, Number(h), Number(min), Number(s ?? 0)));
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    ...(s === undefined ? {} : { second: '2-digit' }),
  }).format(date);
}

/** Zona IANA del navegador; solo como respaldo cuando el recurso no trae `timeZone`. */
export function browserTimeZone(): IanaTimeZone {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
