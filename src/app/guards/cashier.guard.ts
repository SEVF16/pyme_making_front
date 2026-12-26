// cashier.guard.ts
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map, take } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';
import { canUseCashier, homeRouteFor } from '../shared/utils/home-route.util';

/**
 * La caja solo la usan los roles que pueden vender (admin, manager, employee).
 * Cualquier otro rol vuelve a su pantalla de inicio.
 */
export const cashierGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  return authService.authState$.pipe(
    take(1),
    map(authState => {
      const role = authState.user?.role;
      return canUseCashier(role) ? true : router.createUrlTree([homeRouteFor(role)]);
    })
  );
};
