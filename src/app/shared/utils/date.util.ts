const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Fecha que llega de la API → Date.
 *
 * Las columnas `date` llegan como 'YYYY-MM-DD'. `new Date('2026-12-20')` las toma
 * como medianoche UTC y en Chile se muestran como el día anterior; aquí se toman
 * en hora local. Los timestamps completos (con hora) se respetan tal cual.
 */
export function toLocalDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  if (!value) return new Date(NaN);
  const match = DATE_ONLY.exec(value.trim());
  return match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(value);
}

/** Tiempo transcurrido en español ("hace 3 días", "ayer"); vacío si la fecha no es válida */
export function relativeTime(value: string | Date | null | undefined): string {
  const date = toLocalDate(value);
  if (isNaN(date.getTime())) return '';
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return rtf.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(-hours, 'hour');
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) return rtf.format(-days, 'day');
  return rtf.format(-Math.round(days / 30), 'month');
}
