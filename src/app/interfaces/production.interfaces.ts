// production.interfaces.ts
// Interfaces y tipos para el módulo de Producción (Production) - Recetas y Órdenes de Producción

export type ProductionOrderStatus =
  | 'draft'
  | 'confirmed'
  | 'in_process'
  | 'finished'
  | 'cancelled';

// ==================== RESPONSE DTOs - PRODUCTO (referencia liviana) ====================

export interface ProductRefDto {
  id: string;
  sku?: string;
  name: string;
  unit?: string;
  price?: number;
  costPrice?: number;
  stock?: number;
}

export interface WarehouseRefDto {
  id: string;
  name?: string;
}

// ==================== RESPONSE DTOs - RECIPES ====================

export interface RecipeItemResponseDto {
  id: string;
  recipeId: string;
  ingredientId: string;
  ingredient?: ProductRefDto | null;
  quantity: number;
  unit: string | null;
  notes: string | null;
}

export interface RecipeResponseDto {
  id: string;
  companyId: string;
  finishedProductId: string;
  finishedProduct?: ProductRefDto | null;
  name: string;
  description: string | null;
  yieldQuantity: number;
  productionTimeMinutes: number | null;
  isActive: boolean;
  notes: string | null;
  recipeItems: RecipeItemResponseDto[];
  createdAt: Date;
  updatedAt: Date;
}

// ==================== CREATE DTOs - RECIPES ====================

export interface CreateRecipeDto {
  finishedProductId: string;
  name: string;
  description?: string;
  yieldQuantity?: number;
  productionTimeMinutes?: number;
  notes?: string;
}

export interface CreateRecipeItemDto {
  ingredientId: string;
  quantity: number;
  unit?: string;
  notes?: string;
}

/** PUT /production/recipes/:id (el producto terminado no se puede cambiar) */
export interface UpdateRecipeDto {
  name?: string;
  description?: string;
  yieldQuantity?: number;
  productionTimeMinutes?: number | null;
  notes?: string;
}

/** PUT /production/recipes/:id/items/:itemId */
export interface UpdateRecipeItemDto {
  quantity?: number;
  unit?: string;
  notes?: string;
}

// ==================== RESPONSE DTOs - PRODUCTION ORDERS ====================

export interface ProductionOrderResponseDto {
  id: string;
  companyId: string;
  recipeId: string;
  recipe?: RecipeResponseDto | null;
  productId: string;
  product?: ProductRefDto | null;
  warehouseId: string;
  warehouse?: WarehouseRefDto | null;
  quantity: number;
  status: ProductionOrderStatus;
  estimatedCost: number | null;
  actualCost: number | null;
  actualUnitCost: number | null;
  scheduledDate: Date | null;
  confirmedAt: Date | null;
  confirmedByUserId: string | null;
  startedAt: Date | null;
  startedByUserId: string | null;
  finishedAt: Date | null;
  finishedByUserId: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: string | null;
  cancellationReason: string | null;
  notes: string | null;
  requestedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ==================== CREATE DTOs - PRODUCTION ORDERS ====================

export interface CreateProductionOrderDto {
  recipeId: string;
  warehouseId: string;
  quantity: number;
  scheduledDate?: Date | string;
  notes?: string;
}

// ==================== ACTION DTOs ====================

export interface CancelProductionOrderDto {
  reason?: string;
}

// ==================== STATS DTOs ====================

export interface ProductionOrderStatsDto {
  totalOrders: number;
  draft: number;
  confirmed: number;
  inProcess: number;
  finished: number;
  cancelled: number;
}

// ==================== API RESPONSE WRAPPER ====================

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  error?: string;
}

// ==================== CONSTANTES ====================

export const PRODUCTION_ORDER_STATUS_LABELS: Record<ProductionOrderStatus, string> = {
  'draft': 'Borrador',
  'confirmed': 'Confirmada',
  'in_process': 'En Proceso',
  'finished': 'Finalizada',
  'cancelled': 'Cancelada'
};

/** Variante de .badge para cada estado (el color siempre va acompañado del texto) */
export const PRODUCTION_ORDER_STATUS_BADGE: Record<ProductionOrderStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  'draft': 'neutral',
  'confirmed': 'info',
  'in_process': 'warning',
  'finished': 'success',
  'cancelled': 'danger'
};

export const PRODUCTION_ORDER_STATUS_COLORS: Record<ProductionOrderStatus, string> = {
  'draft': '#6b7280',
  'confirmed': '#3b82f6',
  'in_process': '#f59e0b',
  'finished': '#10b981',
  'cancelled': '#ef4444'
};

// ==================== UTILIDADES ====================

/**
 * Verifica si una acción de workflow está permitida según el estado de la orden de producción
 */
export function canPerformAction(
  status: ProductionOrderStatus,
  action: 'confirm' | 'start' | 'execute' | 'cancel'
): boolean {
  const permissions: Record<ProductionOrderStatus, string[]> = {
    'draft': ['confirm', 'cancel'],
    // El backend permite ejecutar directamente una orden confirmada (la inicia automáticamente)
    'confirmed': ['start', 'execute', 'cancel'],
    'in_process': ['execute', 'cancel'],
    'finished': [],
    'cancelled': []
  };

  return permissions[status]?.includes(action) || false;
}

/**
 * Calcula el costo estimado de una receta según sus insumos y el costo de cada uno.
 * costPerUnit: mapa ingredientId -> costPrice unitario
 */
export function calculateEstimatedRecipeCost(
  items: { ingredientId: string; quantity: number }[],
  costPerUnit: Record<string, number>
): number {
  return items.reduce((total, item) => {
    const unitCost = costPerUnit[item.ingredientId] || 0;
    return total + (item.quantity * unitCost);
  }, 0);
}

/**
 * Calcula el costo estimado total de una orden de producción a partir del costo
 * unitario estimado de la receta (por unidad de yieldQuantity) y la cantidad solicitada.
 */
export function calculateEstimatedOrderCost(
  recipeCost: number,
  recipeYieldQuantity: number,
  orderQuantity: number
): number {
  if (!recipeYieldQuantity || recipeYieldQuantity <= 0) return 0;
  const unitCost = recipeCost / recipeYieldQuantity;
  return unitCost * orderQuantity;
}


/** Costo de un lote según el costo (costPrice) actual de cada insumo */
export function recipeBatchCost(recipe: Pick<RecipeResponseDto, 'recipeItems'>): number {
  return (recipe.recipeItems || []).reduce(
    (total, item) => total + (Number(item.ingredient?.costPrice) || 0) * (Number(item.quantity) || 0),
    0
  );
}

/** Costo por unidad producida */
export function recipeUnitCost(recipe: Pick<RecipeResponseDto, 'recipeItems' | 'yieldQuantity'>): number {
  const yieldQuantity = Number(recipe.yieldQuantity) || 0;
  return yieldQuantity > 0 ? recipeBatchCost(recipe) / yieldQuantity : 0;
}

/** Insumos que no tienen costo registrado (el costo estimado queda incompleto) */
export function itemsWithoutCost(recipe: Pick<RecipeResponseDto, 'recipeItems'>): number {
  return (recipe.recipeItems || []).filter(item => !(Number(item.ingredient?.costPrice) > 0)).length;
}

/** Código corto legible de una orden (#A1B2C3D4) */
export function shortOrderCode(id: string): string {
  return '#' + (id || '').slice(0, 8).toUpperCase();
}
