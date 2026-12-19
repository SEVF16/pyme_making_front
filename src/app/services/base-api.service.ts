// base-api.service.ts
import { Injectable } from '@angular/core';
import { HttpClient, HttpParams, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../environments/development';
import { HeadersService } from './headers.service';

/**
 * El backend (NestJS) envuelve TODAS las respuestas exitosas con su
 * ResponseInterceptor: { success, data, statusCode, message, timestamp, path }.
 *
 * - Los métodos get/post/put/patch/delete devuelven la respuesta completa
 *   (útil cuando el componente necesita `response.data`).
 * - Los métodos *Data devuelven directamente `response.data` (el DTO del backend).
 */
export function unwrapApiResponse<T>(response: any): T {
  if (
    response !== null &&
    typeof response === 'object' &&
    'success' in response &&
    'data' in response
  ) {
    return response.data as T;
  }
  return response as T;
}

@Injectable({
  providedIn: 'root'
})
export class BaseApiService {
  protected readonly baseUrl = environment.apiUrl;

  constructor(
    protected http: HttpClient,
    protected headersService: HeadersService
  ) {}

  // ===== Respuesta completa (envoltorio del backend) =====

  protected get<T>(endpoint: string, params?: any): Observable<T> {
    return this.http.get<T>(`${this.baseUrl}/${endpoint}`, {
      params: this.buildHttpParams(params),
      headers: this.getHeaders()
    });
  }

  protected post<T>(endpoint: string, data: any): Observable<T> {
    return this.http.post<T>(`${this.baseUrl}/${endpoint}`, data, { headers: this.getHeaders() });
  }

  protected put<T>(endpoint: string, data: any): Observable<T> {
    return this.http.put<T>(`${this.baseUrl}/${endpoint}`, data, { headers: this.getHeaders() });
  }

  protected delete<T>(endpoint: string): Observable<T> {
    return this.http.delete<T>(`${this.baseUrl}/${endpoint}`, { headers: this.getHeaders() });
  }

  protected patch<T>(endpoint: string, data: any): Observable<T> {
    return this.http.patch<T>(`${this.baseUrl}/${endpoint}`, data, { headers: this.getHeaders() });
  }

  // ===== Solo el payload (`response.data`) =====

  protected getData<T>(endpoint: string, params?: any): Observable<T> {
    return this.get<any>(endpoint, params).pipe(map(res => unwrapApiResponse<T>(res)));
  }

  protected postData<T>(endpoint: string, data: any): Observable<T> {
    return this.post<any>(endpoint, data).pipe(map(res => unwrapApiResponse<T>(res)));
  }

  protected putData<T>(endpoint: string, data: any): Observable<T> {
    return this.put<any>(endpoint, data).pipe(map(res => unwrapApiResponse<T>(res)));
  }

  protected patchData<T>(endpoint: string, data: any): Observable<T> {
    return this.patch<any>(endpoint, data).pipe(map(res => unwrapApiResponse<T>(res)));
  }

  protected deleteData<T>(endpoint: string): Observable<T> {
    return this.delete<any>(endpoint).pipe(map(res => unwrapApiResponse<T>(res)));
  }

  /** Tenant (companyId) de la sesión actual */
  protected get sessionTenantId(): string | null {
    return this.headersService.getTenantId();
  }

  /**
   * Construye HttpParams ignorando null/undefined/''.
   * Importante: el backend usa `forbidNonWhitelisted`, por lo que
   * no se deben enviar parámetros vacíos ni desconocidos.
   */
  protected buildHttpParams(params?: Record<string, any>): HttpParams {
    let httpParams = new HttpParams();
    if (!params) {
      return httpParams;
    }

    Object.keys(params).forEach(key => {
      const value = params[key];
      if (value === null || value === undefined || value === '') {
        return;
      }
      httpParams = httpParams.set(key, value instanceof Date ? value.toISOString() : String(value));
    });

    return httpParams;
  }

  private getHeaders(): HttpHeaders {
    const allHeaders = this.headersService.getHeaders();
    let httpHeaders = new HttpHeaders();

    Object.keys(allHeaders).forEach(key => {
      httpHeaders = httpHeaders.set(key, allHeaders[key]);
    });

    return httpHeaders;
  }
}
