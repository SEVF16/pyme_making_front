import { HttpClient } from '@angular/common/http';
import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { map, Observable } from 'rxjs';
import { BaseApiService } from '../base-api.service';
import { HeadersService } from '../headers.service';
import { ApiResponse } from '../../interfaces/api-response.interfaces';
import {
  ICreateSupplierDto,
  ISupplier,
  ISupplierListResult,
  ISupplierQuery,
  IUpdateSupplierDto,
} from '../../interfaces/suppliers/suppliers.interfaces';

@Injectable({
  providedIn: 'root'
})
export class SuppliersService extends BaseApiService {
  private currentTenantId: string | null = null;

  constructor(
    override http: HttpClient,
    override headersService: HeadersService,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    super(http, headersService);
    this.initializeTenantId();
  }

  private initializeTenantId(): void {
    if (this.isBrowser()) {
      const tenantId = localStorage.getItem('tenant_id');
      if (tenantId) {
        this.setTenantId(tenantId);
      }
    }
  }

  private isBrowser(): boolean {
    return isPlatformBrowser(this.platformId);
  }

  setTenantId(tenantId: string): void {
    this.currentTenantId = tenantId;
    this.headersService.setHeader('x-tenant-id', tenantId);

    if (this.isBrowser()) {
      localStorage.setItem('tenant_id', tenantId);
    }
  }

  getTenantId(): string | null {
    return this.currentTenantId;
  }

  getSuppliers(params: Omit<ISupplierQuery, 'companyId'>): Observable<ApiResponse<ISupplierListResult>> {
    this.ensureTenantId();

    const queryParams: ISupplierQuery = {
      ...params,
      companyId: this.currentTenantId!,
    };

    return this.get<ApiResponse<ISupplierListResult>>('suppliers', queryParams).pipe(
      map(response => response)
    );
  }

  getSupplierById(id: string): Observable<ApiResponse<ISupplier>> {
    this.ensureTenantId();
    return this.get<ApiResponse<ISupplier>>(`suppliers/${id}`);
  }

  createSupplier(dto: ICreateSupplierDto): Observable<ApiResponse<ISupplier>> {
    this.ensureTenantId();
    return this.post<ApiResponse<ISupplier>>('suppliers', dto);
  }

  updateSupplier(id: string, dto: IUpdateSupplierDto): Observable<ApiResponse<ISupplier>> {
    this.ensureTenantId();
    return this.put<ApiResponse<ISupplier>>(`suppliers/${id}`, dto);
  }

  deleteSupplier(id: string): Observable<void> {
    this.ensureTenantId();
    return this.delete<void>(`suppliers/${id}`);
  }

  private ensureTenantId(): void {
    // Resincronizar con la sesión (HeadersService es la fuente única del tenant)
    const sessionTenant = this.headersService.getTenantId();
    if (sessionTenant && sessionTenant !== this.currentTenantId) {
      this.setTenantId(sessionTenant);
    }

    if (!this.currentTenantId) {
      throw new Error('Tenant ID no está configurado. Inicia sesión nuevamente.');
    }
  }
}
