/**
 * Extrae un mensaje legible de un error HTTP del backend.
 * El GlobalExceptionFilter responde { message: string | string[] }.
 */
export function apiErrorMessage(err: any, fallback: string): string {
  if (err?.status === 0) {
    return 'No hay conexión con el servidor. Revisa que el backend esté en ejecución.';
  }
  const message = err?.error?.message;
  if (Array.isArray(message) && message.length) {
    return message.join('. ');
  }
  if (typeof message === 'string' && message.trim()) {
    return message;
  }
  return fallback;
}
