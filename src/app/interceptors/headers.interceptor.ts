import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { HeadersService } from '../services/headers.service';
import { AuthService } from '../services/auth.service';

/**
 * Agrega los headers centralizados (Authorization, x-tenant-id, Accept...)
 * a todas las peticiones HTTP.
 */
export const headersInterceptor: HttpInterceptorFn = (req, next) => {
  const headersService = inject(HeadersService);
  const headers = { ...headersService.getHeaders() };

  // Con FormData el navegador debe fijar el boundary del multipart
  if (req.body instanceof FormData) {
    delete headers['Content-Type'];
  }

  // No pisar headers definidos explícitamente en la petición
  Object.keys(headers).forEach(key => {
    if (req.headers.has(key)) {
      delete headers[key];
    }
  });

  return next(req.clone({ setHeaders: headers }));
};

/**
 * Si el backend responde 401 (token vencido o inválido) se cierra la sesión
 * y se redirige al login conservando la URL de retorno.
 */
export const authErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const authService = inject(AuthService);

  return next(req).pipe(
    catchError((error: unknown) => {
      const isLoginRequest = req.url.includes('/auth/login');

      if (error instanceof HttpErrorResponse && error.status === 401 && !isLoginRequest && authService.isAuthenticated) {
        const returnUrl = router.url && !router.url.startsWith('/login') ? router.url : undefined;
        authService.forceLogout();
        router.navigate(['/login'], {
          queryParams: { expired: 1, ...(returnUrl ? { returnUrl } : {}) }
        });
      }

      return throwError(() => error);
    })
  );
};
