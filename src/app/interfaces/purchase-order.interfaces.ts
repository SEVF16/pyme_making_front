// purchase-order.interfaces.ts
// Interfaces y tipos para el módulo de Órdenes de Compra

export type PurchaseOrderStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'SENT_TO_SUPPLIER'
  | 'PARTIALLY_RECEIVED'
  | 'RECEIVED'
  | 'CANCELLED';

export type PurchaseOrderType =
  | 'STANDARD'
  | 'URGENT'
  | 'BLANKET'
  | 'SERVICE';

// ==================== RESPONSE DTOs ====================

/** Ítem tal como lo devuelve la API (GET /purchase-orders/:id) */
export interface PurchaseOrderItemResponseDto {
  id: string;
  purchaseOrderId: string;
  productId?: string;
  /** Nombre/descripción de la línea */
  description: string;
  sku?: string;
  unit: string;
  quantity: number;
  receivedQuantity: number;
  pendingQuantity: number;
  unitPrice: number;
  discount: number;
  lineTotal: number;
  expectedDeliveryDate?: Date;
  notes?: string;
  isFullyReceived: boolean;
  isPartiallyReceived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface SupplierDataSnapshot {
  name: string;
  rut?: string;
  email?: string;
  phone?: string;
  address?: string;
}

export interface PurchaseOrderResponseDto {
  id: string;
  companyId: string;
  orderNumber: string;
  supplierId: string;
  type: PurchaseOrderType;
  status: PurchaseOrderStatus;
  currency: string;
  exchangeRate?: number;

  // Fechas del flujo (las envía la API tal cual)
  orderDate?: Date | string;
  expectedDeliveryDate?: Date | string;
  approvedDate?: Date | string | null;
  sentDate?: Date | string | null;
  receivedDate?: Date | string | null;

  // Totales
  subtotal: number;
  discountTotal: number;
  /** IVA de la orden (la API no lo calcula por ítem) */
  taxTotal: number;
  shippingCost: number;
  total: number;

  // Condiciones
  paymentTerms?: string | null;
  shippingMethod?: string | null;
  referenceDocument?: string | null;
  notes?: string | null;
  internalNotes?: string | null;
  /** Id del usuario que aprobó */
  approvedBy?: string | null;

  /** Snapshot de los datos del proveedor al crear la orden */
  supplierData?: SupplierDataSnapshot;

  items: PurchaseOrderItemResponseDto[];
  itemCount: number;
  /** 0-100 (el listado y la ficha lo calculan sobre los ítems) */
  receiptPercentage: number;

  createdAt: Date | string;
  updatedAt: Date | string;

  // Banderas: la API envía algunas y el servicio deriva el resto del estado
  isDraft?: boolean;
  isPendingApproval?: boolean;
  isApproved?: boolean;
  isSentToSupplier?: boolean;
  isPartiallyReceived?: boolean;
  isFullyReceived?: boolean;
  isCancelled?: boolean;
  canBeEdited?: boolean;
  canBeApproved?: boolean;
  canBeSent?: boolean;
  canBeReceived?: boolean;
  canBeCancelled?: boolean;
}

// ==================== CREATE DTOs ====================

/** Ítem que recibe la API al crear/editar una orden */
export interface CreatePurchaseOrderItemDto {
  productId?: string;
  /** Nombre/descripción de la línea (obligatorio) */
  description: string;
  sku?: string;
  unit?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  expectedDeliveryDate?: string;
  notes?: string;
}

export interface CreatePurchaseOrderDto {
  companyId: string;
  supplierId: string;
  type?: PurchaseOrderType;
  currency?: string;
  expectedDeliveryDate?: Date | string;
  notes?: string;
  /** IVA total de la orden */
  taxTotal?: number;
  items: CreatePurchaseOrderItemDto[];
}

// ==================== UPDATE DTOs ====================

/** El proveedor no se cambia al editar. Si se envían items, reemplazan a los actuales */
export interface UpdatePurchaseOrderDto {
  type?: PurchaseOrderType;
  currency?: string;
  expectedDeliveryDate?: Date | string;
  notes?: string;
  taxTotal?: number;
  items?: CreatePurchaseOrderItemDto[];
}

export type UpdatePurchaseOrderItemDto = Partial<CreatePurchaseOrderItemDto>;

// ==================== ACTION DTOs ====================

/** Aprobar: la API solo guarda quién aprueba (no admite notas) */
export interface ApprovePurchaseOrderDto {
  approvedBy?: string;
}

/** Recibir un ítem: la cantidad se suma a lo ya recibido y entra al inventario */
export interface ReceiveItemDto {
  itemId: string;
  quantity: number;
  notes?: string;
}

// ==================== QUERY DTOs ====================

export interface PurchaseOrderQueryDto {
  page?: number;
  limit?: number;
  status?: PurchaseOrderStatus;
  type?: PurchaseOrderType;
  supplierId?: string;
  orderNumber?: string;
  fromDate?: Date | string;
  toDate?: Date | string;
  minAmount?: number;
  maxAmount?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

// ==================== STATS DTOs ====================

export interface PurchaseOrderStatsDto {
  totalOrders: number;
  totalAmount: number;
  /** Órdenes esperando aprobación */
  pendingApproval: number;
  /** Enviadas al proveedor o parcialmente recibidas */
  pendingReceipt: number;
  received: number;
  cancelled: number;
  averageOrderAmount: number;
}

// ==================== API RESPONSE WRAPPER ====================

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  error?: string;
}

export interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

// ==================== CONSTANTES ====================

export const PURCHASE_ORDER_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  'DRAFT': 'Borrador',
  'PENDING_APPROVAL': 'Pendiente de Aprobación',
  'APPROVED': 'Aprobada',
  'SENT_TO_SUPPLIER': 'Enviada a Proveedor',
  'PARTIALLY_RECEIVED': 'Parcialmente Recibida',
  'RECEIVED': 'Recibida Completa',
  'CANCELLED': 'Cancelada'
};

export const PURCHASE_ORDER_TYPE_LABELS: Record<PurchaseOrderType, string> = {
  'STANDARD': 'Estándar',
  'URGENT': 'Urgente',
  'BLANKET': 'Marco',
  'SERVICE': 'Servicio'
};

export const PURCHASE_ORDER_STATUS_COLORS: Record<PurchaseOrderStatus, string> = {
  'DRAFT': '#6b7280',
  'PENDING_APPROVAL': '#f59e0b',
  'APPROVED': '#3b82f6',
  'SENT_TO_SUPPLIER': '#8b5cf6',
  'PARTIALLY_RECEIVED': '#06b6d4',
  'RECEIVED': '#10b981',
  'CANCELLED': '#ef4444'
};

export const PURCHASE_ORDER_TYPE_COLORS: Record<PurchaseOrderType, string> = {
  'STANDARD': '#6b7280',
  'URGENT': '#ef4444',
  'BLANKET': '#8b5cf6',
  'SERVICE': '#06b6d4'
};

// ==================== UTILIDADES ====================

export function calculateItemTotal(
  quantity: number,
  unitPrice: number,
  taxPercentage: number = 0
): number {
  const subtotal = quantity * unitPrice;
  const tax = subtotal * (taxPercentage / 100);
  return subtotal + tax;
}

export function calculateOrderTotals(items: { quantity: number; unitPrice: number; taxPercentage?: number }[]): {
  subtotal: number;
  tax: number;
  total: number;
} {
  let subtotal = 0;
  let tax = 0;

  items.forEach(item => {
    const itemSubtotal = item.quantity * item.unitPrice;
    const itemTax = itemSubtotal * ((item.taxPercentage || 0) / 100);

    subtotal += itemSubtotal;
    tax += itemTax;
  });

  return {
    subtotal,
    tax,
    total: subtotal + tax
  };
}

export function calculateReceiptPercentage(items: PurchaseOrderItemResponseDto[]): number {
  if (!items || items.length === 0) return 0;

  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
  const receivedQuantity = items.reduce((sum, item) => sum + item.receivedQuantity, 0);

  if (totalQuantity === 0) return 0;

  return Math.round((receivedQuantity / totalQuantity) * 100);
}
