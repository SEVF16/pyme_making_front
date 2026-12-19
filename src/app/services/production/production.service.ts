// production.service.ts
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { BaseApiService } from '../base-api.service';
import { HeadersService } from '../headers.service';

import {
  RecipeResponseDto,
  RecipeItemResponseDto,
  CreateRecipeDto,
  CreateRecipeItemDto,
  UpdateRecipeDto,
  UpdateRecipeItemDto,
  ProductionOrderResponseDto,
  CreateProductionOrderDto,
  CancelProductionOrderDto,
  ProductionOrderStatsDto,
  ProductRefDto
} from '../../interfaces/production.interfaces';

const num = (value: unknown): number => Number(value) || 0;
const numOrNull = (value: unknown): number | null =>
  value === null || value === undefined || value === '' ? null : Number(value);

/**
 * Producción: recetas (BOM) y órdenes de producción.
 * Normaliza los decimales (PostgreSQL los envía como string) para que
 * la vista pueda calcular costos y cantidades sin conversiones.
 */
@Injectable({
  providedIn: 'root'
})
export class ProductionService extends BaseApiService {
  constructor(
    override http: HttpClient,
    override headersService: HeadersService
  ) {
    super(http, headersService);
  }

  // ==================== RECIPES ====================

  createRecipe(dto: CreateRecipeDto): Observable<RecipeResponseDto> {
    return this.postData<RecipeResponseDto>('production/recipes', dto).pipe(map(r => this.normalizeRecipe(r)));
  }

  updateRecipe(id: string, dto: UpdateRecipeDto): Observable<RecipeResponseDto> {
    return this.putData<RecipeResponseDto>(`production/recipes/${id}`, dto).pipe(map(r => this.normalizeRecipe(r)));
  }

  getRecipes(): Observable<RecipeResponseDto[]> {
    return this.getData<RecipeResponseDto[]>('production/recipes').pipe(
      map(list => (list || []).map(r => this.normalizeRecipe(r)))
    );
  }

  getActiveRecipes(): Observable<RecipeResponseDto[]> {
    return this.getData<RecipeResponseDto[]>('production/recipes/active').pipe(
      map(list => (list || []).map(r => this.normalizeRecipe(r)))
    );
  }

  getRecipeById(id: string): Observable<RecipeResponseDto> {
    return this.getData<RecipeResponseDto>(`production/recipes/${id}`).pipe(map(r => this.normalizeRecipe(r)));
  }

  addRecipeItem(recipeId: string, dto: CreateRecipeItemDto): Observable<RecipeItemResponseDto> {
    return this.postData<RecipeItemResponseDto>(`production/recipes/${recipeId}/items`, dto);
  }

  updateRecipeItem(recipeId: string, itemId: string, dto: UpdateRecipeItemDto): Observable<RecipeResponseDto> {
    return this.putData<RecipeResponseDto>(`production/recipes/${recipeId}/items/${itemId}`, dto).pipe(
      map(r => this.normalizeRecipe(r))
    );
  }

  removeRecipeItem(recipeId: string, itemId: string): Observable<RecipeResponseDto> {
    return this.deleteData<RecipeResponseDto>(`production/recipes/${recipeId}/items/${itemId}`).pipe(
      map(r => this.normalizeRecipe(r))
    );
  }

  activateRecipe(id: string): Observable<RecipeResponseDto> {
    return this.putData<RecipeResponseDto>(`production/recipes/${id}/activate`, {}).pipe(map(r => this.normalizeRecipe(r)));
  }

  deactivateRecipe(id: string): Observable<RecipeResponseDto> {
    return this.putData<RecipeResponseDto>(`production/recipes/${id}/deactivate`, {}).pipe(map(r => this.normalizeRecipe(r)));
  }

  // ==================== PRODUCTION ORDERS ====================

  createOrder(dto: CreateProductionOrderDto): Observable<ProductionOrderResponseDto> {
    return this.postData<ProductionOrderResponseDto>('production/orders', dto).pipe(map(o => this.normalizeOrder(o)));
  }

  getOrders(): Observable<ProductionOrderResponseDto[]> {
    return this.getData<ProductionOrderResponseDto[]>('production/orders').pipe(
      map(list => (list || []).map(o => this.normalizeOrder(o)))
    );
  }

  getActiveOrders(): Observable<ProductionOrderResponseDto[]> {
    return this.getData<ProductionOrderResponseDto[]>('production/orders/active').pipe(
      map(list => (list || []).map(o => this.normalizeOrder(o)))
    );
  }

  getOrderById(id: string): Observable<ProductionOrderResponseDto> {
    return this.getData<ProductionOrderResponseDto>(`production/orders/${id}`).pipe(map(o => this.normalizeOrder(o)));
  }

  /** DRAFT → CONFIRMED (valida stock de insumos en la bodega) */
  confirmOrder(id: string): Observable<ProductionOrderResponseDto> {
    return this.putData<ProductionOrderResponseDto>(`production/orders/${id}/confirm`, {}).pipe(map(o => this.normalizeOrder(o)));
  }

  /** CONFIRMED → IN_PROCESS */
  startOrder(id: string): Observable<ProductionOrderResponseDto> {
    return this.putData<ProductionOrderResponseDto>(`production/orders/${id}/start`, {}).pipe(map(o => this.normalizeOrder(o)));
  }

  /** Descuenta insumos, ingresa el producto terminado y calcula el costo real → FINISHED. Irreversible. */
  executeOrder(id: string): Observable<ProductionOrderResponseDto> {
    return this.putData<ProductionOrderResponseDto>(`production/orders/${id}/execute`, {}).pipe(map(o => this.normalizeOrder(o)));
  }

  cancelOrder(id: string, dto?: CancelProductionOrderDto): Observable<ProductionOrderResponseDto> {
    return this.putData<ProductionOrderResponseDto>(`production/orders/${id}/cancel`, dto || {}).pipe(
      map(o => this.normalizeOrder(o))
    );
  }

  getStats(): Observable<ProductionOrderStatsDto> {
    return this.getData<ProductionOrderStatsDto>('production/stats');
  }

  // ==================== NORMALIZACIÓN ====================

  private normalizeProduct(product?: ProductRefDto | null): ProductRefDto | null {
    if (!product) return product ?? null;
    return {
      ...product,
      price: numOrNull(product.price) ?? undefined,
      costPrice: numOrNull(product.costPrice) ?? undefined,
      stock: numOrNull(product.stock) ?? undefined
    };
  }

  private normalizeRecipe(recipe: RecipeResponseDto): RecipeResponseDto {
    if (!recipe) return recipe;
    return {
      ...recipe,
      yieldQuantity: num(recipe.yieldQuantity) || 1,
      productionTimeMinutes: numOrNull(recipe.productionTimeMinutes),
      finishedProduct: this.normalizeProduct(recipe.finishedProduct),
      recipeItems: (recipe.recipeItems || []).map(item => ({
        ...item,
        quantity: num(item.quantity),
        ingredient: this.normalizeProduct(item.ingredient)
      }))
    };
  }

  private normalizeOrder(order: ProductionOrderResponseDto): ProductionOrderResponseDto {
    if (!order) return order;
    return {
      ...order,
      quantity: num(order.quantity),
      estimatedCost: numOrNull(order.estimatedCost),
      actualCost: numOrNull(order.actualCost),
      actualUnitCost: numOrNull(order.actualUnitCost),
      product: this.normalizeProduct(order.product),
      recipe: order.recipe ? this.normalizeRecipe(order.recipe) : order.recipe
    };
  }
}
