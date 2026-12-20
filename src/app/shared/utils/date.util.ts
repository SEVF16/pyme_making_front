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
