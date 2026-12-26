/**
 * Quién puede usar la caja (POS del cajero) y a dónde llega cada rol al iniciar sesión.
 *
 * - admin, manager y employee pueden vender y cuadrar caja.
 * - viewer (solo lectura) y super-admin (administra la plataforma, no una tienda) no.
 * - El empleado entra directo a la caja; admin y manager van al panel de gestión.
 */
export const CASHIER_ROLES: readonly string[] = ['admin', 'manager', 'employee'];

export function canUseCashier(role?: string | null): boolean {
  return !!role && CASHIER_ROLES.includes(role);
}

export function homeRouteFor(role?: string | null): string {
  return role === 'employee' ? '/caja' : '/dashboard';
}
