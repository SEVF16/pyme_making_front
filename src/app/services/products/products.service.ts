// products.service.ts
import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import { BaseApiService } from '../base-api.service';
import { HttpClient } from '@angular/common/http';
import { HeadersService } from '../headers.service';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { 
  Product, 
  CreateProductDto, 
  UpdateProductDto, 
  UpdateStockDto, 
  ProductQueryParams, 
  PaginatedProductsResponse,
  StockMovementResponseDto,
  ProductSummary,
  ProductCategoryOption,
  SyncProductVariantsDto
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

  createProduct(dto: CreateProductDto): Observable<ApiResponse<Product>> {
    this.ensureTenantId();
    return this.post<ApiResponse<Product>>('products', dto).pipe(
      map(response => response)
    );
  }
  updateProduct(id: string, dto: UpdateProductDto): Observable<ApiResponse<Product>> {
    this.ensureTenantId();
  
    // La API rechaza `id` en el cuerpo (forbidNonWhitelisted)
    const { id: _, ...updateData } = dto as UpdateProductDto & { id?: string };

    return this.put<ApiResponse<Product>>(`products/${id}`, updateData).pipe(
      map(response => response)
    );
  }

  updateProductStock(id: string, dto: UpdateStockDto): Observable<ApiResponse<Product>> {
    this.ensureTenantId();

    
    return this.put<ApiResponse<Product>>(`products/${id}/stock`, dto).pipe(
      map(response => response)
    );
  }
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

  getProduct(id: string): Observable<ApiResponse<Product>> {
    this.ensureTenantId();


    return this.get<ApiResponse<Product>>(`products/${id}`).pipe(
      map(response => response)
    );
  }

    getProductHistoryMovement(id: string): Observable<ApiPaginatedResponse<StockMovementResponseDto>> {
    this.ensureTenantId();


    return this.post<ApiPaginatedResponse<StockMovementResponseDto>>(`products/${id}/stock-history`, {}).pipe(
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

  /**
   * Catálogo del punto de venta: productos y servicios activos que se pueden vender
   * (las variantes, no el producto padre), filtrados en el servidor por texto y categoría.
   */
  getPosCatalog(options: { search?: string; category?: string; limit?: number } = {}): Observable<{ result: Product[]; hasNext: boolean }> {
    this.ensureTenantId();
    return this.getData<{ result: Product[]; hasNext: boolean }>('products', {
      limit: options.limit ?? 60,
      offset: 0,
      sortField: 'name',
      sortDirection: 'ASC',
      status: 'active',
      excludeVariantParents: true,
      search: options.search?.trim() || undefined,
      category: options.category || undefined,
    }).pipe(
      map(page => ({
        hasNext: !!page?.hasNext,
        result: (page?.result || []).map(p => ({
          ...p,
          price: Number(p.price) || 0,
          stock: Number(p.stock) || 0,
          minStock: Number(p.minStock) || 0,
        })),
      }))
    );
  }

  /** Categorías que puede usar la empresa (lista global + propias), en orden de visualización */
  getCategories(): Observable<ProductCategoryOption[]> {
    this.ensureTenantId();
    return this.getData<ProductCategoryOption[]>('product-categories').pipe(map(list => list || []));
  }

  /**
   * Catálogo para el listado: productos simples y padres (sin las variantes) con costo,
   * categoría y stock mínimo. Los decimales llegan como texto y se normalizan a número.
   */
  getCatalogPage(limit: number = 100): Observable<{ result: Product[]; hasNext: boolean }> {
    this.ensureTenantId();
    return this.getData<{ result: Product[]; hasNext: boolean }>('products', {
      limit,
      offset: 0,
      sortField: 'name',
      sortDirection: 'ASC',
      excludeVariants: true,
    }).pipe(
      map(page => ({
        hasNext: !!page?.hasNext,
        result: (page?.result || []).map(p => ({
          ...p,
          price: Number(p.price) || 0,
          costPrice: p.costPrice !== undefined && p.costPrice !== null ? Number(p.costPrice) : undefined,
          stock: Number(p.stock) || 0,
          minStock: Number(p.minStock) || 0,
          variantCount: Number(p.variantCount) || 0,
          variantStock: Number(p.variantStock) || 0,
        })),
      }))
    );
  }

  getProductsSearch(params: ProductQueryParams): Observable<ApiResponse<Product[]>> {
    this.ensureTenantId();
    


    return this.get<ApiResponse<Product[]>>('products/search/summary', params).pipe(
      map(response => response)
    );
  }

  getProductById(id: string): Observable<ApiResponse<Product>> {
    this.ensureTenantId();
    return this.get<ApiResponse<Product>>(`products/${id}`);
  }

  deleteProduct(id: string): Observable<void> {
    this.ensureTenantId();
    return this.delete<void>(`products/${id}`);
  }

  // ===== VARIANTES =====

  /** Variantes de un producto padre (sin las descontinuadas) */
  getProductVariants(parentId: string): Observable<Product[]> {
    this.ensureTenantId();
    return this.getData<Product[]>(`products/${parentId}/variants`).pipe(
      map(list => (list || []).map(v => this.normalizeNumbers(v)))
    );
  }

  /**
   * Guarda la edición del formulario de producto:
   * PUT del producto (sin variantes: la API rechaza campos extra) y, si tiene
   * variantes, PUT /products/:id/variants con la lista completa.
   */
  updateProductWithVariants(id: string, dto: CreateProductDto): Observable<Product> {
    const { variantOptions, variants, ...productData } = dto;
    return this.updateProduct(id, productData).pipe(
      switchMap(response => variants
        ? this.syncProductVariants(id, { variantOptions, variants }).pipe(map(() => response.data))
        : of(response.data))
    );
  }

  /** Crea, actualiza y descontinúa variantes en una sola llamada */
  syncProductVariants(parentId: string, dto: SyncProductVariantsDto): Observable<Product[]> {
    this.ensureTenantId();
    return this.putData<Product[]>(`products/${parentId}/variants`, dto).pipe(
      map(list => list || [])
    );
  }

  /** Los decimales llegan como string desde la API */
  private normalizeNumbers<T extends Partial<Product>>(p: T): T {
    return {
      ...p,
      price: Number(p.price) || 0,
      costPrice: p.costPrice !== undefined && p.costPrice !== null ? Number(p.costPrice) : undefined,
      stock: Number(p.stock) || 0,
    };
  }

  /**
   * Búsqueda rápida de productos por nombre, SKU, descripción o código de barras
   * (GET /products/search/summary?q=). Devuelve directamente el arreglo.
   */
  searchProductsSummary(query: string): Observable<ProductSummary[]> {
    this.ensureTenantId();
    return this.getData<ProductSummary[]>('products/search/summary', { q: query, excludeVariantParents: true }).pipe(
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
      excludeVariantParents: true, // Se vende la variante (talla, color), no el padre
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
      excludeVariantParents: true,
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