import { formatInstant, type FormatOptions, type IanaTimeZone, type IsoInstant } from './datetime';

export interface LocalDateTimeProps extends FormatOptions {
  /** Instante UTC del contrato ("...Z"). */
  instant: IsoInstant;
  /** Zona IANA del contexto (sede, jornada, tenant). */
  timeZone: IanaTimeZone;
  /** Texto si el valor no es válido; por defecto un guion. */
  fallback?: string;
  className?: string;
}

/**
 * Muestra un instante UTC en la zona IANA del contexto dentro de un <time> accesible.
 * Si el instante o la zona son inválidos, muestra `fallback` en lugar de lanzar.
 */
export function LocalDateTime({ instant, timeZone, fallback = '—', className, ...format }: LocalDateTimeProps) {
  let text: string;
  try {
    text = formatInstant(instant, timeZone, format);
  } catch {
    return <span className={className}>{fallback}</span>;
  }
  return (
    <time dateTime={instant} title={`${instant} (${timeZone})`} className={className}>
      {text}
    </time>
  );
}
