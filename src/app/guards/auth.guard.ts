// auth.guard.ts
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map, take } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';
import { homeRouteFor } from '../shared/utils/home-route.util';

/**
 * Rutas privadas: si no hay sesión redirige a /login conservando la URL
 * solicitada para volver a ella después de iniciar sesión.
 */
export const authGuard: CanActivateFn = (route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  return authService.authState$.pipe(
    take(1),
    map(authState => {
      if (authState.isAuthenticated) {
        return true;
      }

      const returnUrl = state.url && state.url !== '/' ? state.url : undefined;
      return router.createUrlTree(['/login'], {
        queryParams: returnUrl ? { returnUrl } : {}
      });
    })
  );
};

/**
 * Rutas públicas (login): si ya hay sesión redirige al inicio.
 */
export const publicGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  return authService.authState$.pipe(
    take(1),
    map(authState => (authState.isAuthenticated ? router.createUrlTree([homeRouteFor(authState.user?.role)]) : true))
  );
};
