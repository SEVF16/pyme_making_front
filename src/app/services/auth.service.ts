import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, throwError, of } from 'rxjs';
import { map, tap, catchError, finalize } from 'rxjs/operators';
import { BaseApiService } from './base-api.service';
import { HeadersService, STORAGE_KEYS } from './headers.service';
import { isPlatformBrowser } from '@angular/common';

// ===== INTERFACES PRINCIPALES =====
export interface LoginRequest {
  email: string;
  password: string;
  companyId: string;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  statusCode: number | null;
  message: string | null;
  timestamp: string;
  path?: string;
}

/** Respuesta de POST /auth/login (dentro de `data`) */
export interface LoginData {
  access_token: string;
  user: User;
  tenant_id: string;
  expires_in: string;
}

export interface LoginResponse extends ApiResponse<LoginData> {}

export interface User {
  id: string;
  email: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  role?: string;
  companyId?: string;
  tenant_id?: string;
  company?: Company;
  permissions?: string[];
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export interface Company {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
}

export interface AuthState {
  isAuthenticated: boolean;
  user: User | null;
  token: string | null;
  loading: boolean;
  error: string | null;
}

export interface LogoutResponse {
  success: boolean;
  message: string;
}

export interface MessageResponse extends ApiResponse<{ message: string }> {}

// ===== SERVICIO DE AUTENTICACIÓN =====
/**
 * Endpoints del backend utilizados:
 *  - POST /auth/login                  → inicio de sesión
 *  - GET  /users/profile               → perfil del usuario autenticado
 *  - POST /users/request-password-reset → solicitar reseteo de contraseña
 *  - POST /users/reset-password        → resetear contraseña con token
 *
 * El backend no expone logout ni refresh-token: el cierre de sesión es local
 * y la expiración del JWT se valida en el cliente (claim `exp`).
 */
@Injectable({
  providedIn: 'root'
})
export class AuthService extends BaseApiService {
  private authStateSubject = new BehaviorSubject<AuthState>({
    isAuthenticated: false,
    user: null,
    token: null,
    loading: false,
    error: null
  });

  public authState$ = this.authStateSubject.asObservable();

  get isAuthenticated(): boolean {
    return this.authStateSubject.value.isAuthenticated;
  }

  get currentUser(): User | null {
    return this.authStateSubject.value.user;
  }

  get authToken(): string | null {
    return this.authStateSubject.value.token;
  }

  get isLoading(): boolean {
    return this.authStateSubject.value.loading;
  }

  get tenantId(): string | null {
    return this.headersService.getTenantId();
  }

  get isSuperAdmin(): boolean {
    return this.currentUser?.role === 'super-admin';
  }

  constructor(
    override http: HttpClient,
    override headersService: HeadersService,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    super(http, headersService);
    if (this.isBrowser()) {
      this.initializeAuth();
    }
  }

  private isBrowser(): boolean {
    return isPlatformBrowser(this.platformId);
  }

  /**
   * Restaurar la sesión guardada (si el token sigue vigente)
   */
  private initializeAuth(): void {
    const token = this.getStoredToken();
    const user = this.getStoredUser();

    if (!token || !user) {
      return;
    }

    if (this.isTokenExpired(token)) {
      this.clearSession();
      return;
    }

    const tenantId = localStorage.getItem(STORAGE_KEYS.tenant) || user.tenant_id || user.companyId;
    this.setAuthData(user, token, tenantId || undefined);
  }

  /**
   * Login del usuario
   */
  login(credentials: LoginRequest): Observable<LoginResponse> {
    this.setLoading(true);
    this.clearError();

    return this.post<LoginResponse>('auth/login', credentials).pipe(
      tap(response => {
        const data = response?.data;
        if (response?.success && data?.access_token && data?.user) {
          const tenantId = data.tenant_id || data.user.tenant_id || data.user.companyId || credentials.companyId;
          this.setAuthData(data.user, data.access_token, tenantId);
          this.clearError();
        } else {
          this.handleLoginError('Respuesta de autenticación inválida');
          throw new Error('Respuesta de autenticación inválida');
        }
      }),
      catchError(error => {
        const message = this.extractErrorMessage(error);
        this.handleLoginError(message);
        return throwError(() => ({ ...error, message }));
      }),
      finalize(() => this.setLoading(false))
    );
  }

  /**
   * Cerrar sesión (local: el backend no expone endpoint de logout)
   */
  logout(): Observable<LogoutResponse> {
    this.clearSession();
    return of({ success: true, message: 'Sesión cerrada' });
  }

  /**
   * Cierra la sesión inmediatamente (usado por el interceptor ante un 401)
   */
  forceLogout(): void {
    this.clearSession();
  }

  /**
   * Verificar si la sesión sigue siendo válida contra el backend
   */
  verifyToken(): Observable<boolean> {
    if (!this.authToken || this.isTokenExpired(this.authToken)) {
      this.clearSession();
      return of(false);
    }

    return this.getProfile().pipe(
      map(() => true),
      catchError(() => {
        this.clearSession();
        return of(false);
      })
    );
  }

  /**
   * Perfil del usuario actual (GET /users/profile)
   */
  getProfile(): Observable<User> {
    return this.getData<User>('users/profile').pipe(
      tap(user => {
        if (user) {
          this.updateAuthState({ user: { ...this.currentUser, ...user } });
          this.storeUser({ ...this.currentUser, ...user } as User);
        }
      })
    );
  }

  /**
   * Solicitar reseteo de contraseña (POST /users/request-password-reset)
   */
  requestPasswordReset(email: string, companyId: string): Observable<MessageResponse> {
    return this.post<MessageResponse>('users/request-password-reset', { email, companyId });
  }

  /**
   * Resetear contraseña con token (POST /users/reset-password)
   */
  resetPassword(token: string, newPassword: string): Observable<MessageResponse> {
    return this.post<MessageResponse>('users/reset-password', { token, newPassword });
  }

  // ===== MANEJO INTERNO =====

  private handleLoginError(error: string): void {
    this.clearSession();
    this.updateAuthState({ error });
  }

  private setAuthData(user: User, token: string, tenantId?: string): void {
    this.headersService.setAuthToken(token);
    if (tenantId) {
      this.headersService.setTenantId(tenantId);
    }

    this.storeAuthData(user, token);

    this.updateAuthState({
      isAuthenticated: true,
      user,
      token,
      error: null
    });
  }

  private clearSession(): void {
    this.headersService.removeAuthToken();
    this.headersService.removeTenantId();
    this.clearStorage();

    this.updateAuthState({
      isAuthenticated: false,
      user: null,
      token: null,
      error: null
    });
  }

  private updateAuthState(partial: Partial<AuthState>): void {
    this.authStateSubject.next({ ...this.authStateSubject.value, ...partial });
  }

  private setLoading(loading: boolean): void {
    this.updateAuthState({ loading });
  }

  private clearError(): void {
    this.updateAuthState({ error: null });
  }

  /**
   * Valida el claim `exp` del JWT (sin verificar firma: solo UX)
   */
  private isTokenExpired(token: string): boolean {
    try {
      const payload = token.split('.')[1];
      if (!payload) {
        return false;
      }
      const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
      if (!json?.exp) {
        return false;
      }
      return Date.now() >= json.exp * 1000;
    } catch {
      return false;
    }
  }

  // ===== ALMACENAMIENTO LOCAL =====

  private storeAuthData(user: User, token: string): void {
    if (!this.isBrowser()) {
      return;
    }

    try {
      localStorage.setItem(STORAGE_KEYS.token, token);
      this.storeUser(user);
    } catch (error) {
      console.warn('Error storing auth data:', error);
    }
  }

  private storeUser(user: User): void {
    if (!this.isBrowser()) {
      return;
    }

    try {
      localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
    } catch {
      // ignorar
    }
  }

  private getStoredToken(): string | null {
    try {
      return localStorage.getItem(STORAGE_KEYS.token);
    } catch {
      return null;
    }
  }

  private getStoredUser(): User | null {
    try {
      const userStr = localStorage.getItem(STORAGE_KEYS.user);
      return userStr ? JSON.parse(userStr) : null;
    } catch {
      return null;
    }
  }

  private clearStorage(): void {
    if (!this.isBrowser()) {
      return;
    }

    try {
      localStorage.removeItem(STORAGE_KEYS.token);
      localStorage.removeItem(STORAGE_KEYS.user);
      localStorage.removeItem(STORAGE_KEYS.refreshToken);
    } catch (error) {
      console.warn('Error clearing storage:', error);
    }
  }

  // ===== UTILIDADES =====

  /**
   * Nombre visible del usuario
   */
  getUserDisplayName(user: User | null = this.currentUser): string {
    if (!user) return '';
    if (user.name) return user.name;
    if (user.fullName) return user.fullName;
    if (user.firstName && user.lastName) {
      return `${user.firstName} ${user.lastName}`;
    }
    if (user.firstName) return user.firstName;
    return user.email;
  }

  /**
   * Iniciales para el avatar
   */
  getUserInitials(user: User | null = this.currentUser): string {
    const name = this.getUserDisplayName(user);
    if (!name) return '?';

    const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
    const initials = parts.length > 1
      ? parts[0][0] + parts[1][0]
      : parts[0]?.slice(0, 2) || '?';

    return initials.toUpperCase();
  }

  private extractErrorMessage(error: any): string {
    if (error?.status === 0) {
      return 'No se pudo conectar con el servidor. Verifica que el backend esté en ejecución.';
    }

    const message = error?.error?.message ?? error?.message;
    if (Array.isArray(message)) {
      return message.join('. ');
    }
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
    if (error?.status === 401) {
      return 'Credenciales inválidas';
    }
    return 'Error desconocido';
  }
}
