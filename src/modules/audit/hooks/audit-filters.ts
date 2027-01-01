import { isCivilDate, type CivilDate, type IanaTimeZone } from '@/shared/datetime';
import {
  AUDIT_ACTIONS,
  AUDIT_ID_MAX_LENGTH,
  AUDIT_MAX_RANGE_DAYS,
  AUDIT_OUTCOMES,
  AUDIT_RESOURCE_ID_MAX_LENGTH,
  AUDIT_RESOURCE_TYPES,
  isAuditFilterId,
  type AuditEventFilters,
} from '../api/types';
import { resolveDateRange, type DateRangeIssue } from './date-range';

/** Filtros de la vista, con los nombres de §13.2 y en el orden del formulario. No hay filtro por tenant (spec regla 6). */
export const AUDIT_FILTER_NAMES = ['actorId', 'resourceType', 'resourceId', 'action', 'outcome', 'from', 'to'] as const;
export type AuditFilterName = (typeof AUDIT_FILTER_NAMES)[number];
/** Valores de la URL y del formulario. `from` y `to` son fechas civiles (`YYYY-MM-DD`), ambas incluidas. */
export type AuditFilterValues = Partial<Record<AuditFilterName, string>>;
/** Motivo por el que un valor no vale. */
export type AuditFilterIssues = Partial<Record<AuditFilterName, string>>;

export const FILTER_LABELS: Readonly<Record<AuditFilterName, string>> = {
  actorId: 'Actor (id)',
  resourceType: 'Tipo de recurso',
  resourceId: 'Recurso (id)',
  action: 'Acción',
  outcome: 'Resultado',
  from: 'Desde',
  to: 'Hasta',
};

const idRule = (maxLength: number) => ({
  isValid: (value: string) => isAuditFilterId(value, maxLength),
  message: `Usa hasta ${maxLength} caracteres, sin saltos de línea ni otros caracteres de control.`,
});
const UNKNOWN_OPTION = 'Elige una opción de la lista.';
const INVALID_DATE = 'Escribe una fecha válida.';
const RANGE_MESSAGES: Readonly<Record<DateRangeIssue, string>> = {
  order: 'La fecha inicial no puede ser posterior a la final (hoy, si no indicas otra).',
  too_long: `El periodo puede abarcar como máximo ${AUDIT_MAX_RANGE_DAYS} días.`,
};

const isOneOf = (known: readonly string[]) => (value: string) => known.includes(value);
/** Años 2000–2999: fuera de ahí no hay eventos, y `YYYY` deja de poder compararse como texto. */
const isFilterDate = (value: string) => isCivilDate(value) && value.startsWith('2');

const RULES: Readonly<Record<AuditFilterName, { isValid: (value: string) => boolean; message: string }>> = {
  actorId: idRule(AUDIT_ID_MAX_LENGTH),
  resourceType: { isValid: isOneOf(AUDIT_RESOURCE_TYPES), message: UNKNOWN_OPTION },
  resourceId: idRule(AUDIT_RESOURCE_ID_MAX_LENGTH),
  action: { isValid: isOneOf(AUDIT_ACTIONS), message: UNKNOWN_OPTION },
  outcome: { isValid: isOneOf(AUDIT_OUTCOMES), message: UNKNOWN_OPTION },
  from: { isValid: isFilterDate, message: INVALID_DATE },
  to: { isValid: isFilterDate, message: INVALID_DATE },
};

export interface ParsedAuditFilters {
  /** Solo los valores válidos. */
  values: AuditFilterValues;
  /** Los que se ignoran, con su motivo. */
  issues: AuditFilterIssues;
  /** Parámetros de §13.2. Sin fechas no llevan `from` ni `to`: el servidor aplica los últimos 30 días. */
  params: AuditEventFilters;
  /** Días incluidos, o `null` con el periodo por defecto. */
  period: { firstDay: CivilDate; lastDay: CivilDate } | null;
}

/** Valida los valores de la URL o del formulario. Uno vacío cuenta como ausente. `today` es la fecha actual en `timeZone`. */
export function parseAuditFilters(raw: AuditFilterValues, timeZone: IanaTimeZone, today: CivilDate): ParsedAuditFilters {
  const values: AuditFilterValues = {};
  const issues: AuditFilterIssues = {};
  for (const name of AUDIT_FILTER_NAMES) {
    const value = raw[name]?.trim();
    if (!value) {
      continue;
    }
    if (RULES[name].isValid(value)) {
      values[name] = value;
    } else {
      issues[name] = RULES[name].message;
    }
  }
  const { from, to, ...rest } = values;
  const params = rest as AuditEventFilters;
  if (from === undefined && to === undefined) {
    return { values, issues, params, period: null };
  }
  const range = resolveDateRange({ from, to } as { from: CivilDate; to?: CivilDate }, timeZone, today);
  if (range.issue) {
    // El periodo no vale en conjunto: se ignoran los dos extremos que se hayan indicado.
    const message = RANGE_MESSAGES[range.issue];
    const rangeIssues = { ...(from && { from: message }), ...(to && { to: message }) };
    return { values: rest, issues: { ...issues, ...rangeIssues }, params, period: null };
  }
  const { firstDay, lastDay } = range;
  return { values, issues, params: { ...params, from: range.from, to: range.to }, period: { firstDay, lastDay } };
}

export function readAuditSearch(search: URLSearchParams): AuditFilterValues {
  return Object.fromEntries(AUDIT_FILTER_NAMES.flatMap((name) => (search.get(name) ? [[name, search.get(name)!]] : [])));
}

/** Query string (`?action=role.create`, o vacía) con los filtros, para la URL y para ir al detalle y volver sin perderlos. */
export function auditSearch(values: AuditFilterValues): string {
  const entries = AUDIT_FILTER_NAMES.flatMap((name) => (values[name] ? [[name, values[name]] as [string, string]] : []));
  const search = new URLSearchParams(entries).toString();
  return search && `?${search}`;
}
