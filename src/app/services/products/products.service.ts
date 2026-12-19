// products.service.ts
import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import { BaseApiService } from '../base-api.service';
import { HttpClient } from '@angular/common/http';
import { HeadersService } from '../headers.service';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { 
  Product, 
  CreateProductDto, 
  UpdateProductDto, 
  UpdateStockDto, 
  ProductQueryParams, 
  PaginatedProductsResponse,
  ProductSummary
} from '../../interfaces/product.interfaces';
import { ApiPaginatedResponse, ApiResponse } from '../../interfaces/api-response.interfaces';

@Injectable({
  providedIn: 'root'
})
export class ProductsService extends BaseApiService {
  private productsSubject = new BehaviorSubject<Product[]>([]);
  public products$ = this.productsSubject.asObservable();

  private currentTenantId: string | null = null;

  constructor(
    override http: HttpClient,
    override headersService: HeadersService,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    super(http, headersService);
    
    // Inicializar tenant-id si está disponible
    this.initializeTenantId();
  }

  // ===== MÉTODOS DE INICIALIZACIÓN =====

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

  // ===== MÉTODOS PARA MANEJAR TENANT-ID =====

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

  clearTenantId(): void {
    this.currentTenantId = null;
    this.headersService.removeHeader('x-tenant-id');
    
    if (this.isBrowser()) {
      localStorage.removeItem('tenant_id');
    }
  }

  // ===== MÉTODOS PRINCIPALES =====

  getProducts(params: ProductQueryParams): Observable<ApiResponse<Product>> {
    this.ensureTenantId();
    
    const queryParams: any = { ...params };
    
    // Asegurar valores por defecto
    if (!queryParams.limit) queryParams.limit = 20;
    if (!queryParams.offset) queryParams.offset = 0;
    if (!queryParams.sortField) queryParams.sortField = 'createdAt';
    if (!queryParams.sortDirection) queryParams.sortDirection = 'DESC';

    return this.get<ApiResponse<Product>>('products', queryParams).pipe(
      map(response => response)
    );
  }

  getProductsSummary(params: ProductQueryParams): Observable<ApiPaginatedResponse<Product>> {
    this.ensureTenantId();

    const queryParams: any = { ...params };

    // Asegurar valores por defecto
    if (!queryParams.limit) queryParams.limit = 20;
    if (!queryParams.offset) queryParams.offset = 0;
    if (!queryParams.sortField) queryParams.sortField = 'createdAt';
    if (!queryParams.sortDirection) queryParams.sortDirection = 'DESC';

    return this.get<ApiPaginatedResponse<Product>>('products/summary', queryParams).pipe(
      map(response => response)
    );
  }

  getProductById(id: string): Observable<ApiResponse<Product>> {
    this.ensureTenantId();
    return this.get<ApiResponse<Product>>(`products/${id}`);
  }

  createProduct(dto: CreateProductDto): Observable<ApiResponse<Product>> {
    this.ensureTenantId();
    return this.post<ApiResponse<Product>>('products', dto);
  }

  updateProduct(id: string, dto: UpdateProductDto): Observable<ApiResponse<Product>> {
    this.ensureTenantId();
    return this.put<ApiResponse<Product>>(`products/${id}`, dto);
  }

  deleteProduct(id: string): Observable<void> {
    this.ensureTenantId();
    return this.delete<void>(`products/${id}`);
  }

  /**
   * Búsqueda rápida de productos por nombre, SKU, descripción o código de barras
   * (GET /products/search/summary?q=). Devuelve directamente el arreglo.
   */
  searchProductsSummary(query: string): Observable<ProductSummary[]> {
    this.ensureTenantId();
    return this.getData<ProductSummary[]>('products/search/summary', { q: query }).pipe(
      map(list => list || [])
    );
  }

  /**
   * Catálogo de venta: productos y servicios ACTIVOS con tipo, unidad y stock
   * (GET /products?status=active). Normaliza los decimales que llegan como string.
   */
  getSalesCatalog(search?: string, limit: number = 100): Observable<Product[]> {
    this.ensureTenantId();
    return this.getData<{ result: Product[] }>('products', {
      limit,
      offset: 0,
      sortField: 'name',
      sortDirection: 'ASC',
      status: 'active',
      search: search?.trim() || undefined,
    }).pipe(
      map(page => (page?.result || []).map(p => ({
        ...p,
        price: Number(p.price) || 0,
        costPrice: p.costPrice !== undefined && p.costPrice !== null ? Number(p.costPrice) : undefined,
        stock: Number(p.stock) || 0,
      })))
    );
  }

  /**
   * Primera página de productos (para selectores sin término de búsqueda)
   */
  getProductOptions(limit: number = 20): Observable<ProductSummary[]> {
    this.ensureTenantId();
    return this.getData<{ result: ProductSummary[] }>('products/summary', {
      limit,
      offset: 0,
      sortField: 'name',
      sortDirection: 'ASC',
    }).pipe(map(page => page?.result || []));
  }

  // ===== MÉTODOS DE VALIDACIÓN =====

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