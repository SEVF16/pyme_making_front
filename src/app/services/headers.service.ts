import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

export const STORAGE_KEYS = {
  token: 'auth_token',
  user: 'auth_user',
  tenant: 'tenant_id',
  refreshToken: 'refresh_token',
} as const;

/**
 * Fuente única de los headers HTTP de la aplicación
 * (Authorization + x-tenant-id), consumidos por BaseApiService y
 * por el headersInterceptor.
 *
 * Al construirse en el navegador se rehidrata desde localStorage, de modo
 * que tras recargar la página todas las peticiones salen con token y tenant
 * aunque ningún servicio haya llamado a setTenantId().
 */
@Injectable({
  providedIn: 'root'
})
export class HeadersService {
  private headers: { [key: string]: string } = {};
  private readonly isBrowser: boolean;

  constructor(@Inject(PLATFORM_ID) platformId: Object) {
    this.isBrowser = isPlatformBrowser(platformId);
    this.setDefaultHeaders();
    this.hydrateFromStorage();
  }

  private setDefaultHeaders(): void {
    this.headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    };
  }

  private hydrateFromStorage(): void {
    if (!this.isBrowser) {
      return;
    }

    try {
      const token = localStorage.getItem(STORAGE_KEYS.token);
      const tenantId = localStorage.getItem(STORAGE_KEYS.tenant);

      if (token) {
        this.headers['Authorization'] = `Bearer ${token}`;
      }
      if (tenantId) {
        this.headers['x-tenant-id'] = tenantId;
      }
    } catch {
      // localStorage no disponible (modo privado, etc.)
    }
  }

  // Obtener todos los headers
  getHeaders(): { [key: string]: string } {
    return { ...this.headers };
  }

  // Establecer un header específico
  setHeader(key: string, value: string): void {
    this.headers[key] = value;
  }

  // Establecer múltiples headers
  setHeaders(headers: { [key: string]: string }): void {
    this.headers = { ...this.headers, ...headers };
  }

  // Remover un header específico
  removeHeader(key: string): void {
    delete this.headers[key];
  }

  // Establecer token de autorización
  setAuthToken(token: string): void {
    this.setHeader('Authorization', `Bearer ${token}`);
  }

  // Remover token de autorización
  removeAuthToken(): void {
    this.removeHeader('Authorization');
  }

  // Establecer tenant ID (header + persistencia)
  setTenantId(tenantId: string): void {
    this.setHeader('x-tenant-id', tenantId);

    if (this.isBrowser) {
      try {
        localStorage.setItem(STORAGE_KEYS.tenant, tenantId);
      } catch {
        // ignorar
      }
    }
  }

  // Tenant ID actual
  getTenantId(): string | null {
    if (this.headers['x-tenant-id']) {
      return this.headers['x-tenant-id'];
    }

    if (this.isBrowser) {
      try {
        return localStorage.getItem(STORAGE_KEYS.tenant);
      } catch {
        return null;
      }
    }

    return null;
  }

  // Remover tenant ID (header + persistencia)
  removeTenantId(): void {
    this.removeHeader('x-tenant-id');

    if (this.isBrowser) {
      try {
        localStorage.removeItem(STORAGE_KEYS.tenant);
      } catch {
        // ignorar
      }
    }
  }

  // Limpiar todos los headers (excepto los por defecto)
  clearHeaders(): void {
    this.setDefaultHeaders();
  }
}
