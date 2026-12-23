// purchase-orders.service.ts
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { BaseApiService, unwrapApiResponse } from '../base-api.service';
import { toPagedResult } from '../pagination.util';

import {
  PurchaseOrderResponseDto,
  CreatePurchaseOrderDto,
  UpdatePurchaseOrderDto,
  ApprovePurchaseOrderDto,
  ReceiveItemDto,
  PurchaseOrderQueryDto,
  PurchaseOrderStatsDto,
  ApiResponse,
  PaginatedResponse
} from '../../interfaces/purchase-order.interfaces';
import { HeadersService } from '../headers.service';

/**
 * Servicio de Órdenes de Compra - alineado con PurchaseOrdersController (backend):
 *
 *  POST   /purchase-orders                    crear
 *  GET    /purchase-orders                    listar (page, limit, search, supplierId, status, type, startDate, endDate, sortBy, sortOrder)
 *  GET    /purchase-orders/:id                detalle
 *  PUT    /purchase-orders/:id                actualizar (solo DRAFT)
 *  DELETE /purchase-orders/:id                eliminar (solo DRAFT)
 *  PATCH  /purchase-orders/:id/submit         enviar a aprobación
 *  PATCH  /purchase-orders/:id/approve        aprobar
 *  PATCH  /purchase-orders/:id/send           enviar al proveedor
 *  POST   /purchase-orders/:id/receive        recibir ítems
 *  PATCH  /purchase-orders/:id/cancel         cancelar
 *  GET    /purchase-orders/stats/summary      estadísticas
 *  GET    /purchase-orders/pending/approval   pendientes de aprobación
 *  GET    /purchase-orders/pending/receipt    pendientes de recepción
 *
 * Nota: el backend no expone endpoints para agregar/editar/eliminar ítems
 * sueltos; los ítems se envían completos al crear o actualizar la orden.
 */
@Injectable({
  providedIn: 'root'
})
export class PurchaseOrdersService extends BaseApiService {
  private readonly endpoint = 'purchase-orders';

  constructor(
    override http: HttpClient,
    override headersService: HeadersService
  ) {
    super(http, headersService);
  }

  // ==================== CRUD ====================

  createPurchaseOrder(purchaseOrder: CreatePurchaseOrderDto): Observable<ApiResponse<PurchaseOrderResponseDto>> {
    return this.post<ApiResponse<PurchaseOrderResponseDto>>(this.endpoint, purchaseOrder);
  }

  getPurchaseOrders(query?: PurchaseOrderQueryDto): Observable<PaginatedResponse<PurchaseOrderResponseDto>> {
    const page = Number(query?.page) || 1;
    const limit = Number(query?.limit) || 10;

    return this.get<any>(this.endpoint, this.buildQueryParams(query)).pipe(
      map(response => {
        const paged = toPagedResult<PurchaseOrderResponseDto>(response, page, limit) as PaginatedResponse<PurchaseOrderResponseDto>;
        return { ...paged, data: (paged.data || []).map(order => this.withStatusFlags(order)) };
      })
    );
  }

  getPurchaseOrderById(id: string): Observable<ApiResponse<PurchaseOrderResponseDto>> {
    return this.get<ApiResponse<PurchaseOrderResponseDto>>(`${this.endpoint}/${id}`).pipe(
      map(response => ({ ...response, data: this.withStatusFlags(response.data) }))
    );
  }

  /**
   * La API no envía las banderas de estado que usa la vista (isPendingApproval,
   * canBeReceived…): se derivan del estado con las mismas reglas de la entidad.
   */
  private withStatusFlags(order: PurchaseOrderResponseDto): PurchaseOrderResponseDto {
    if (!order) return order;
    const status = order.status;
    return {
      ...order,
      isDraft: status === 'DRAFT',
      isPendingApproval: status === 'PENDING_APPROVAL',
      isApproved: status === 'APPROVED',
      isSentToSupplier: status === 'SENT_TO_SUPPLIER',
      isCancelled: status === 'CANCELLED',
      canBeEdited: status === 'DRAFT',
      canBeApproved: status === 'PENDING_APPROVAL',
      canBeSent: status === 'APPROVED',
      canBeReceived: status === 'SENT_TO_SUPPLIER' || status === 'PARTIALLY_RECEIVED',
      canBeCancelled: !['RECEIVED', 'PARTIALLY_RECEIVED', 'CANCELLED'].includes(status),
    };
  }

  updatePurchaseOrder(id: string, purchaseOrder: UpdatePurchaseOrderDto): Observable<ApiResponse<PurchaseOrderResponseDto>> {
    return this.put<ApiResponse<PurchaseOrderResponseDto>>(`${this.endpoint}/${id}`, purchaseOrder);
  }

  deletePurchaseOrder(id: string): Observable<ApiResponse<void>> {
    return this.delete<ApiResponse<void>>(`${this.endpoint}/${id}`);
  }

  // ==================== FLUJO DE APROBACIÓN ====================

  /** DRAFT → PENDING_APPROVAL */
  submitForApproval(id: string): Observable<ApiResponse<PurchaseOrderResponseDto>> {
    return this.patch<ApiResponse<PurchaseOrderResponseDto>>(`${this.endpoint}/${id}/submit`, {}).pipe(this.withFlags());
  }

  /** PENDING_APPROVAL → APPROVED */
  approvePurchaseOrder(id: string, dto: ApprovePurchaseOrderDto = {}): Observable<ApiResponse<PurchaseOrderResponseDto>> {
    return this.patch<ApiResponse<PurchaseOrderResponseDto>>(`${this.endpoint}/${id}/approve`, dto).pipe(this.withFlags());
  }

  /** APPROVED → SENT_TO_SUPPLIER */
  sendToSupplier(id: string): Observable<ApiResponse<PurchaseOrderResponseDto>> {
    return this.patch<ApiResponse<PurchaseOrderResponseDto>>(`${this.endpoint}/${id}/send`, {}).pipe(this.withFlags());
  }

  /** SENT_TO_SUPPLIER → PARTIALLY_RECEIVED → RECEIVED (POST en el backend) */
  receiveItems(id: string, dto: ReceiveItemDto): Observable<ApiResponse<PurchaseOrderResponseDto>> {
    return this.post<ApiResponse<PurchaseOrderResponseDto>>(`${this.endpoint}/${id}/receive`, dto).pipe(this.withFlags());
  }

  /** Cancela la orden (no se puede si ya tiene recepciones) */
  cancelPurchaseOrder(id: string): Observable<ApiResponse<PurchaseOrderResponseDto>> {
    return this.patch<ApiResponse<PurchaseOrderResponseDto>>(`${this.endpoint}/${id}/cancel`, {}).pipe(this.withFlags());
  }

  private withFlags() {
    return map((response: ApiResponse<PurchaseOrderResponseDto>) => ({ ...response, data: this.withStatusFlags(response.data) }));
  }

  // ==================== CONSULTAS ====================

  getStats(fromDate?: Date, toDate?: Date): Observable<ApiResponse<PurchaseOrderStatsDto>> {
    const params: any = {};
    if (fromDate) params['startDate'] = fromDate.toISOString();
    if (toDate) params['endDate'] = toDate.toISOString();
    return this.get<ApiResponse<PurchaseOrderStatsDto>>(`${this.endpoint}/stats/summary`, params);
  }

  getPurchaseOrdersByStatus(status: string, page: number = 1, limit: number = 10): Observable<PaginatedResponse<PurchaseOrderResponseDto>> {
    return this.getPurchaseOrders({ status: status as any, page, limit });
  }

  getPendingApproval(): Observable<PurchaseOrderResponseDto[]> {
    return this.get<any>(`${this.endpoint}/pending/approval`).pipe(
      map(response => unwrapApiResponse<PurchaseOrderResponseDto[]>(response) || [])
    );
  }

  getPendingReceipt(): Observable<PurchaseOrderResponseDto[]> {
    return this.get<any>(`${this.endpoint}/pending/receipt`).pipe(
      map(response => unwrapApiResponse<PurchaseOrderResponseDto[]>(response) || [])
    );
  }

  getPurchaseOrdersBySupplier(supplierId: string, page: number = 1, limit: number = 10): Observable<PaginatedResponse<PurchaseOrderResponseDto>> {
    return this.getPurchaseOrders({ supplierId, page, limit });
  }

  searchByOrderNumber(orderNumber: string): Observable<PaginatedResponse<PurchaseOrderResponseDto>> {
    return this.getPurchaseOrders({ orderNumber, limit: 50 });
  }

  // ==================== UTILIDADES ====================

  /**
   * Mapea el query del front a los parámetros aceptados por PurchaseOrderQueryDto
   * del backend (que rechaza parámetros desconocidos).
   */
  private buildQueryParams(query?: PurchaseOrderQueryDto): Record<string, any> {
    if (!query) return {};

    const toIso = (value?: Date | string) =>
      value instanceof Date ? value.toISOString().slice(0, 10) : value;

    return {
      page: query.page,
      limit: query.limit,
      status: query.status,
      type: query.type,
      supplierId: query.supplierId,
      search: query.orderNumber,
      startDate: toIso(query.fromDate),
      endDate: toIso(query.toDate),
      sortBy: query.sortBy,
      sortOrder: query.sortOrder ? query.sortOrder.toUpperCase() : undefined,
    };
  }
}
