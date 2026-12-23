export type SupplierBusinessType = 'individual' | 'business';
export type SupplierStatus = 'active' | 'inactive' | 'blocked';
export type PaymentTermType = 'NET' | 'END_OF_MONTH' | 'IMMEDIATE' | 'ADVANCE';

export interface ISupplierPaymentTerms {
  days: number;
  type: PaymentTermType;
  description?: string;
}

/**
 * Interface para el modelo de Proveedor (Response del backend)
 */
export interface ISupplier {
  id: string;
  rut: string;
  displayName: string;
  firstName: string;
  lastName?: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  region: string;
  postalCode: string;
  businessType: SupplierBusinessType;
  types: string[];
  status: SupplierStatus;
  website?: string;
  supplierCode: string;
  paymentTerms?: ISupplierPaymentTerms;
  supplierRating?: number;
  minimumOrderAmount: number;
  totalSales: number;
  deliveryLeadTimeDays?: number;
  additionalInfo?: Record<string, any>;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  reliabilityScore?: number;
  category?: string;
}

/**
 * DTO para crear un nuevo proveedor
 */
export interface ICreateSupplierDto {
  rut: string;
  firstName: string;
  lastName?: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  region: string;
  postalCode: string;
  businessType: SupplierBusinessType;
  companyId: string;
  website?: string;
  supplierCode?: string;
  paymentTerms?: ISupplierPaymentTerms;
  supplierRating?: number;
  minimumOrderAmount?: number;
  deliveryLeadTimeDays?: number;
  additionalInfo?: Record<string, any>;
  /** Solo al editar: activo, inactivo o bloqueado */
  status?: SupplierStatus;
}

/**
 * DTO para actualizar un proveedor existente
 */
export interface IUpdateSupplierDto extends Partial<Omit<ICreateSupplierDto, 'companyId' | 'rut'>> {
  status?: SupplierStatus;
}

export interface ISupplierQuery {
  companyId: string;
  status?: SupplierStatus;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ISupplierListResult {
  data: ISupplier[];
  total: number;
}

export const SUPPLIER_BUSINESS_TYPE_LABELS: Record<SupplierBusinessType, string> = {
  individual: 'Individual',
  business: 'Empresa',
};

export const SUPPLIER_STATUS_LABELS: Record<SupplierStatus, string> = {
  active: 'Activo',
  inactive: 'Inactivo',
  blocked: 'Bloqueado',
};
