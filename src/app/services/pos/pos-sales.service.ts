import { Injectable, Inject, PLATFORM_ID } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { toPagedResult } from '../pagination.util';
import { isPlatformBrowser } from '@angular/common';
import { BaseApiService } from '../base-api.service';
import { HeadersService } from '../headers.service';
import {
  POSSaleResponseDto,
  CreatePOSSaleDto,
  UpdatePOSSaleDto,
  CompletePOSSaleDto,
  CancelPOSSaleDto,
  RefundPOSSaleDto,
  POSSaleQueryDto,
  POSSalesStatsDto,
  SalesByPaymentMethodDto
} from '../../interfaces/pos.interfaces';
import { PaginatedResponse } from '../../interfaces/purchase-order.interfaces';


@Injectable({
  providedIn: 'root'
})
export class POSSalesService extends BaseApiService {
  private tenantId: string | null = null;
  private endpoint = 'pos/sales';

  constructor(
    override http: HttpClient,
    override headersService: HeadersService,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    super(http, headersService);
    this.initializeTenantId();
  }

  /**
   * Inicializa el tenant-id desde localStorage (solo en browser)
   */
  private initializeTenantId(): void {
    if (isPlatformBrowser(this.platformId)) {
      this.tenantId = localStorage.getItem('tenant_id');
    }
  }

  /**
   * Asegura que el tenant-id esté configurado antes de cada petición
   */
  private ensureTenantId(): void {
    if (isPlatformBrowser(this.platformId)) {
      const currentTenantId = localStorage.getItem('tenant_id');
      if (currentTenantId && currentTenantId !== this.tenantId) {
        this.tenantId = currentTenantId;
        this.headersService.setTenantId(currentTenantId);
      }
    }
  }

  /**
   * Crear una nueva venta
   */
  create(dto: CreatePOSSaleDto): Observable<POSSaleResponseDto> {
    this.ensureTenantId();
    return this.postData<POSSaleResponseDto>(this.endpoint, dto);
  }

  /**
   * Actualizar una venta
   */
  update(id: string, dto: UpdatePOSSaleDto): Observable<POSSaleResponseDto> {
    this.ensureTenantId();
    return this.putData<POSSaleResponseDto>(`${this.endpoint}/${id}`, dto);
  }

  /**
   * Obtener ventas abiertas
   */
  getOpenSales(): Observable<POSSaleResponseDto[]> {
    this.ensureTenantId();
    return this.getData<POSSaleResponseDto[]>(`${this.endpoint}/open`);
  }

  /**
   * Obtener estadísticas de ventas
   */
  getSalesStats(startDate?: string, endDate?: string): Observable<POSSalesStatsDto> {
    this.ensureTenantId();
    const params: any = {};
    if (startDate) params.startDate = startDate;
    if (endDate) params.endDate = endDate;

    return this.getData<POSSalesStatsDto>(`${this.endpoint}/stats`, params);
  }

  /**
   * Obtener ventas por método de pago
   */
  getSalesByPaymentMethod(startDate?: string, endDate?: string): Observable<SalesByPaymentMethodDto> {
    this.ensureTenantId();
    const params: any = {};
    if (startDate) params.startDate = startDate;
    if (endDate) params.endDate = endDate;

    return this.getData<SalesByPaymentMethodDto>(`${this.endpoint}/by-payment-method`, params);
  }

  /**
   * Completar venta
   */
  completeSale(id: string, dto: CompletePOSSaleDto): Observable<POSSaleResponseDto> {
    this.ensureTenantId();
    return this.patchData<POSSaleResponseDto>(`${this.endpoint}/${id}/complete`, dto);
  }

  /**
   * Reintentar la finalización de una venta que quedó esperando su documento
   * (PATCH /pos/sales/:id/retry-completion)
   */
  retryCompletion(id: string): Observable<POSSaleResponseDto> {
    this.ensureTenantId();
    return this.patchData<POSSaleResponseDto>(`${this.endpoint}/${id}/retry-completion`, {});
  }

  /**
   * Cancelar venta
   */
  cancelSale(id: string, dto: CancelPOSSaleDto): Observable<POSSaleResponseDto> {
    this.ensureTenantId();
    return this.patchData<POSSaleResponseDto>(`${this.endpoint}/${id}/cancel`, dto);
  }

  /**
   * Reembolsar venta
   */
  refundSale(id: string, dto: RefundPOSSaleDto): Observable<POSSaleResponseDto> {
    this.ensureTenantId();
    return this.patchData<POSSaleResponseDto>(`${this.endpoint}/${id}/refund`, dto);
  }

  /**
   * Listar ventas con filtros
   */
  list(query?: POSSaleQueryDto): Observable<PaginatedResponse<POSSaleResponseDto>> {
    this.ensureTenantId();
    const page = Number(query?.page) || 1;
    const limit = Number((query as any)?.limit) || 10;
    // El backend pagina por limit/offset (PaginationDto)
    return this.get<any>(this.endpoint, { ...query, limit, offset: (page - 1) * limit }).pipe(
      map(response => toPagedResult<POSSaleResponseDto>(response, page, limit) as PaginatedResponse<POSSaleResponseDto>)
    );
  }

  /**
   * Obtener venta por ID
   */
  getById(id: string): Observable<POSSaleResponseDto> {
    this.ensureTenantId();
    return this.getData<POSSaleResponseDto>(`${this.endpoint}/${id}`);
  }


}
