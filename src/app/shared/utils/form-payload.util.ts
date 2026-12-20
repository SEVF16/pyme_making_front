/**
 * Quita de un payload los campos opcionales sin completar ('' / null / undefined),
 * también dentro de objetos anidados y arreglos (ej. ítems de un documento).
 *
 * El backend valida con class-validator y `forbidNonWhitelisted`: un campo que llega
 * como '' se valida igual (@IsUUID, @IsDateString…) y la petición falla con 400.
 * Omitirlo equivale a "no informado".
 */
export function compactPayload<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(item => compactPayload(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== '' && v !== null && v !== undefined)
      .map(([k, v]) => [k, compactPayload(v)]);
    return Object.fromEntries(entries) as T;
  }
  return value;
}
