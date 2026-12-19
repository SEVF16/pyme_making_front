// inventory.service.ts
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { BaseApiService } from '../base-api.service';
import { HeadersService } from '../headers.service';
import {
  AddStockDto,
  InventoryStock,
  ProductTotalStock,
  RemoveStockDto,
  StockLevel,
  StockMovement,
  TransferStockDto,
  TransferStockResult,
} from '../../interfaces/inventory.interfaces';

/**
 * Inventario multi-bodega - InventoryController (backend /inventory)
 *
 *  POST /inventory/add-stock                       ingreso de stock a una bodega
 *  POST /inventory/remove-stock                    salida de stock de una bodega
 *  POST /inventory/transfer-stock                  transferencia entre bodegas
 *  GET  /inventory/product/:productId              stock total del producto
 *  GET  /inventory/product/:productId/warehouses   stock por bodega
 *  GET  /inventory/product/:productId/history      kardex (?warehouseId, ?limit)
 *  GET  /inventory/warehouse/:warehouseId          inventario de una bodega
 *  GET  /inventory/low-stock                       stock bajo (?minStock)
 *  GET  /inventory/out-of-stock                    sin stock
 *
 * Los campos decimal de PostgreSQL (lastCost, reservedQuantity, unitCost,
 * totalCost) llegan como string: se normalizan a number.
 */
@Injectable({
  providedIn: 'root'
})
export class InventoryService extends BaseApiService {
  private readonly endpoint = 'inventory';

  constructor(
    override http: HttpClient,
    override headersService: HeadersService
  ) {
    super(http, headersService);
  }

  // ==================== OPERACIONES ====================

  addStock(dto: AddStockDto): Observable<InventoryStock> {
    return this.postData<InventoryStock>(`${this.endpoint}/add-stock`, this.clean(dto))
      .pipe(map(stock => this.normalizeStock(stock)));
  }

  removeStock(dto: RemoveStockDto): Observable<InventoryStock> {
    return this.postData<InventoryStock>(`${this.endpoint}/remove-stock`, this.clean(dto))
      .pipe(map(stock => this.normalizeStock(stock)));
  }

  transferStock(dto: TransferStockDto): Observable<TransferStockResult> {
    return this.postData<TransferStockResult>(`${this.endpoint}/transfer-stock`, this.clean(dto))
      .pipe(map(result => ({
        from: this.normalizeStock(result?.from),
        to: this.normalizeStock(result?.to),
      })));
  }

  // ==================== CONSULTAS ====================

  getProductTotalStock(productId: string): Observable<ProductTotalStock> {
    return this.getData<ProductTotalStock>(`${this.endpoint}/product/${productId}`).pipe(
      map(res => ({ productId, totalStock: Number(res?.totalStock) || 0 }))
    );
  }

  getProductStockByWarehouse(productId: string): Observable<InventoryStock[]> {
    return this.getData<InventoryStock[]>(`${this.endpoint}/product/${productId}/warehouses`)
      .pipe(map(list => (list || []).map(s => this.normalizeStock(s))));
  }

  getProductHistory(productId: string, warehouseId?: string, limit: number = 100): Observable<StockMovement[]> {
    return this.getData<StockMovement[]>(`${this.endpoint}/product/${productId}/history`, { warehouseId, limit })
      .pipe(map(list => (list || []).map(m => this.normalizeMovement(m))));
  }

  getWarehouseStock(warehouseId: string): Observable<InventoryStock[]> {
    return this.getData<InventoryStock[]>(`${this.endpoint}/warehouse/${warehouseId}`)
      .pipe(map(list => (list || []).map(s => this.normalizeStock(s))));
  }

  getLowStock(minStock: number = 10): Observable<InventoryStock[]> {
    return this.getData<InventoryStock[]>(`${this.endpoint}/low-stock`, { minStock })
      .pipe(map(list => (list || []).map(s => this.normalizeStock(s))));
  }

  getOutOfStock(): Observable<InventoryStock[]> {
    return this.getData<InventoryStock[]>(`${this.endpoint}/out-of-stock`)
      .pipe(map(list => (list || []).map(s => this.normalizeStock(s))));
  }

  // ==================== HELPERS DE DOMINIO (UI) ====================

  /** Cantidad disponible (no reservada) */
  available(stock: InventoryStock): number {
    return (stock.quantity || 0) - (stock.reservedQuantity || 0);
  }

  /** Valorización: cantidad × último costo (o costo del producto) */
  value(stock: InventoryStock): number {
    const cost = stock.lastCost ?? this.toNumber(stock.product?.costPrice) ?? 0;
    return (stock.quantity || 0) * (cost || 0);
  }

  /** Nivel de stock según el mínimo del producto (o umbral indicado) */
  level(stock: InventoryStock, fallbackMin: number = 10): StockLevel {
    const qty = stock.quantity || 0;
    if (qty < 0) return 'negative';
    if (qty === 0) return 'out';
    const min = stock.product?.minStock ?? fallbackMin;
    return qty <= min ? 'low' : 'ok';
  }

  // ==================== NORMALIZACIÓN ====================

  private normalizeStock(stock: InventoryStock): InventoryStock {
    if (!stock) return stock;
    return {
      ...stock,
      quantity: Number(stock.quantity) || 0,
      reservedQuantity: this.toNumber(stock.reservedQuantity) ?? 0,
      lastCost: this.toNumber(stock.lastCost),
      product: stock.product
        ? {
            ...stock.product,
            minStock: this.toNumber(stock.product.minStock),
            maxStock: this.toNumber(stock.product.maxStock),
          }
        : stock.product,
    };
  }

  private normalizeMovement(movement: StockMovement): StockMovement {
    if (!movement) return movement;
    return {
      ...movement,
      quantity: Number(movement.quantity) || 0,
      previousStock: Number(movement.previousStock) || 0,
      newStock: Number(movement.newStock) || 0,
      unitCost: this.toNumber(movement.unitCost),
      totalCost: this.toNumber(movement.totalCost),
    };
  }

  private toNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  /** El backend usa forbidNonWhitelisted: no enviar campos vacíos */
  private clean<T extends object>(dto: T): Partial<T> {
    const result: any = {};
    Object.entries(dto).forEach(([key, value]) => {
      if (value === null || value === undefined) return;
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) return;
        result[key] = trimmed;
        return;
      }
      result[key] = value;
    });
    return result;
  }
}
