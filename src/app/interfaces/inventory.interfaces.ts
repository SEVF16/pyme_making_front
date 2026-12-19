// inventory.interfaces.ts
// Modelos del módulo de Bodegas e Inventario multi-bodega.
// Reflejan las entidades del backend: Warehouse, InventoryStock y StockMovement
// (erp/src/modules/inventory).

// ==================== BODEGAS ====================

export enum WarehouseStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  MAINTENANCE = 'maintenance',
}

export interface Warehouse {
  id: string;
  companyId: string;
  code: string;
  name: string;
  description?: string | null;
  location?: string | null;
  address?: string | null;
  status: WarehouseStatus;
  isDefault: boolean;
  capacity?: number | null;
  additionalInfo?: Record<string, any> | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

/** POST /warehouses */
export interface CreateWarehouseDto {
  name: string;
  code: string;
  description?: string;
  location?: string;
  address?: string;
  isDefault?: boolean;
  capacity?: number;
}

/** PUT /warehouses/:id (el código no es editable) */
export interface UpdateWarehouseDto {
  name?: string;
  description?: string;
  location?: string;
  address?: string;
  capacity?: number;
}

// ==================== STOCK ====================

/** Producto tal como llega en las relaciones de inventario */
export interface InventoryProductRef {
  id: string;
  name: string;
  sku: string;
  price?: number | string;
  costPrice?: number | string | null;
  minStock?: number | null;
  maxStock?: number | null;
  unit?: string | null;
  category?: string | null;
  brand?: string | null;
  status?: string;
  barcode?: string | null;
}

/** Stock de un producto en una bodega (tabla inventory_stocks) */
export interface InventoryStock {
  id: string;
  productId: string;
  product?: InventoryProductRef;
  warehouseId: string;
  warehouse?: Warehouse;
  companyId: string;
  quantity: number;
  reservedQuantity?: number | null;
  lastCost?: number | null;
  createdAt: string;
  updatedAt: string;
}

/** GET /inventory/product/:productId */
export interface ProductTotalStock {
  productId: string;
  totalStock: number;
}

// ==================== MOVIMIENTOS (KARDEX) ====================

export enum MovementType {
  IN = 'in',
  OUT = 'out',
  TRANSFER = 'transfer',
}

export enum MovementReason {
  // Entradas
  PURCHASE = 'purchase',
  CUSTOMER_RETURN = 'customer_return',
  PRODUCTION = 'production',
  ADJUSTMENT_IN = 'adjustment_in',
  // Salidas
  SALE = 'sale',
  SUPPLIER_RETURN = 'supplier_return',
  DAMAGE = 'damage',
  LOSS = 'loss',
  ADJUSTMENT_OUT = 'adjustment_out',
  // Transferencias
  TRANSFER = 'transfer',
  // Otros
  INVENTORY_COUNT = 'inventory_count',
  INITIAL_STOCK = 'initial_stock',
}

export interface StockMovement {
  id: string;
  companyId: string;
  productId: string;
  product?: InventoryProductRef;
  warehouseId: string;
  warehouse?: Warehouse;
  type: MovementType;
  reason: MovementReason;
  /** Positivo = entrada, negativo = salida */
  quantity: number;
  previousStock: number;
  newStock: number;
  userId?: string | null;
  reference?: string | null;
  notes?: string | null;
  destinationWarehouseId?: string | null;
  transferReference?: string | null;
  unitCost?: number | null;
  totalCost?: number | null;
  createdAt: string;
}

/** POST /inventory/add-stock */
export interface AddStockDto {
  productId: string;
  warehouseId: string;
  quantity: number;
  reason?: MovementReason;
  reference?: string;
  notes?: string;
  unitCost?: number;
}

/** POST /inventory/remove-stock */
export interface RemoveStockDto {
  productId: string;
  warehouseId: string;
  quantity: number;
  reason?: MovementReason;
  reference?: string;
  notes?: string;
}

/** POST /inventory/transfer-stock */
export interface TransferStockDto {
  productId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantity: number;
  notes?: string;
  reference?: string;
}

export interface TransferStockResult {
  from: InventoryStock;
  to: InventoryStock;
}

export type StockOperation = 'in' | 'out' | 'transfer';

// ==================== CATÁLOGOS DE UI ====================

export interface OptionItem<T = string> {
  label: string;
  value: T;
  description?: string;
}

export const INBOUND_REASONS: OptionItem<MovementReason>[] = [
  { label: 'Compra', value: MovementReason.PURCHASE, description: 'Ingreso por compra a proveedor' },
  { label: 'Devolución de cliente', value: MovementReason.CUSTOMER_RETURN },
  { label: 'Producción', value: MovementReason.PRODUCTION, description: 'Producto terminado' },
  { label: 'Ajuste positivo', value: MovementReason.ADJUSTMENT_IN },
  { label: 'Stock inicial', value: MovementReason.INITIAL_STOCK },
  { label: 'Toma de inventario', value: MovementReason.INVENTORY_COUNT },
];

export const OUTBOUND_REASONS: OptionItem<MovementReason>[] = [
  { label: 'Venta', value: MovementReason.SALE },
  { label: 'Devolución a proveedor', value: MovementReason.SUPPLIER_RETURN },
  { label: 'Producto dañado', value: MovementReason.DAMAGE },
  { label: 'Pérdida / merma', value: MovementReason.LOSS },
  { label: 'Ajuste negativo', value: MovementReason.ADJUSTMENT_OUT },
  { label: 'Toma de inventario', value: MovementReason.INVENTORY_COUNT },
];

export const MOVEMENT_REASON_LABELS: Record<MovementReason, string> = {
  [MovementReason.PURCHASE]: 'Compra',
  [MovementReason.CUSTOMER_RETURN]: 'Devolución de cliente',
  [MovementReason.PRODUCTION]: 'Producción',
  [MovementReason.ADJUSTMENT_IN]: 'Ajuste positivo',
  [MovementReason.SALE]: 'Venta',
  [MovementReason.SUPPLIER_RETURN]: 'Devolución a proveedor',
  [MovementReason.DAMAGE]: 'Producto dañado',
  [MovementReason.LOSS]: 'Pérdida / merma',
  [MovementReason.ADJUSTMENT_OUT]: 'Ajuste negativo',
  [MovementReason.TRANSFER]: 'Transferencia',
  [MovementReason.INVENTORY_COUNT]: 'Toma de inventario',
  [MovementReason.INITIAL_STOCK]: 'Stock inicial',
};

export const WAREHOUSE_STATUS_LABELS: Record<WarehouseStatus, string> = {
  [WarehouseStatus.ACTIVE]: 'Activa',
  [WarehouseStatus.INACTIVE]: 'Inactiva',
  [WarehouseStatus.MAINTENANCE]: 'Mantenimiento',
};

/** Nivel de stock para badges/alertas */
export type StockLevel = 'ok' | 'low' | 'out' | 'negative';
