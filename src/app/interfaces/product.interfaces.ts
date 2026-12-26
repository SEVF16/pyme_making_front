/**
 * Tipo de producto disponible en el sistema
 */
export type ProductType = 'physical' | 'digital' | 'service';

/** Categoría de producto disponible para la empresa (lista global + propias) */
export interface ProductCategoryOption {
  id: string;
  /** Es también el valor que se guarda en el producto */
  name: string;
  description?: string | null;
  isGlobal: boolean;
}

/**
 * Información adicional del producto (campos dinámicos)
 */
export interface ProductAdditionalInfo {
  [key: string]: string | number | boolean;
}

/**
 * Atributo de variante del producto padre (ej: Talla → 38, 39, 40)
 */
export interface ProductVariantOption {
  name: string;
  values: string[];
}

/**
 * Variante a crear o actualizar. Los campos omitidos se heredan del padre.
 */
export interface ProductVariantInput {
  id?: string;
  attributes: Record<string, string>;
  sku?: string;
  price?: number;
  costPrice?: number;
  stock?: number;
  minStock?: number;
  barcode?: string;
}

/**
 * PUT /products/:id/variants — lista completa: con id se actualiza, sin id se crea,
 * las que no vienen se descontinúan
 */
export interface SyncProductVariantsDto {
  variantOptions?: ProductVariantOption[];
  variants: ProductVariantInput[];
}

/**
 * Interface para el modelo de Producto
 * Define la estructura de datos de un producto en el sistema
 */
export interface Product {
  // Identificación básica
  id?: string;
  sku: string;
  name: string;
  description: string;
  barcode?: string;

  // Información comercial
  price: number;
  costPrice?: number;
  category: string;
  brand?: string;
  productType: ProductType;
  
  // Inventario
  unit?: string;
  stock?: number;
  minStock?: number;
  maxStock?: number;
  allowNegativeStock?: boolean;

  // Características físicas
  weight?: number;
  dimensions?: string;

  // Multimedia y clasificación
  images?: string[];
  tags?: string[];
  additionalInfo?: ProductAdditionalInfo;

  // Estado y relaciones
  isActive?: boolean;
  status?: 'active' | 'inactive' | 'discontinued' | string;
  companyId: string;

  // Variantes: el padre (hasVariants) no se vende ni lleva stock; se venden sus variantes
  parentProductId?: string | null;
  hasVariants?: boolean;
  variantOptions?: ProductVariantOption[] | null;
  variantAttributes?: Record<string, string> | null;
  variantCount?: number;
  variantStock?: number;

  // Auditoría (opcional)
  createdAt?: Date;
  updatedAt?: Date;
}


export interface StockMovementResponseDto {
  id: string;
  productId: string;
  movementType: 'in' | 'out' | 'adjustment';
  quantity: number;
  previousStock: number;
  newStock: number;
  reason?: string;
  reference?: string;
  userId?: string;
  unitCost?: number;
  totalCost?: number;
  createdAt: Date;
  product?: {
    sku: string;
    name: string;
    category: string;
  };
}
/**
 * DTO para crear un nuevo producto
 * Contiene solo los campos necesarios para la creación
 */
export interface CreateProductDto {
  sku: string;
  name: string;
  description: string;
  price: number;
  costPrice?: number;
  category: string;
  brand?: string;
  productType: ProductType;
  unit?: string;
  stock?: number;
  minStock?: number;
  maxStock?: number;
  weight?: number;
  dimensions?: string;
  images?: string[];
  barcode?: string;
  isActive?: boolean;
  allowNegativeStock?: boolean;
  companyId: string;
  tags?: string[];
  additionalInfo?: ProductAdditionalInfo;
  /** Si se envían, el producto se crea como padre con estas variantes */
  variantOptions?: ProductVariantOption[];
  variants?: ProductVariantInput[];
}

/**
 * DTO para actualizar un producto existente (todos los campos opcionales).
 * El id va en la URL: la API rechaza campos que no conoce (forbidNonWhitelisted).
 * Las variantes se guardan aparte con PUT /products/:id/variants.
 */
export type UpdateProductDto = Partial<Omit<CreateProductDto, 'variantOptions' | 'variants'>>;


/**
 * Clase para el modelo de Producto con valores por defecto
 * Útil para instanciar productos con configuración inicial
 */
export class ProductModel implements Product {
  id?: string;
  sku: string;
  name: string;
  description: string;
  price: number;
  costPrice?: number;
  category: string;
  brand?: string;
  productType: ProductType;
  unit: string;
  stock: number;
  minStock: number;
  maxStock: number;
  weight?: number;
  dimensions?: string;
  images: string[];
  barcode?: string;
  isActive: boolean;
  allowNegativeStock: boolean;
  companyId: string;
  tags: string[];
  additionalInfo?: ProductAdditionalInfo;
  createdAt?: Date;
  updatedAt?: Date;

  constructor(data?: Partial<Product>) {
    // Identificación básica
    this.id = data?.id;
    this.sku = data?.sku || '';
    this.name = data?.name || '';
    this.description = data?.description || '';
    this.barcode = data?.barcode;

    // Información comercial
    this.price = data?.price || 0;
    this.costPrice = data?.costPrice;
    this.category = data?.category || '';
    this.brand = data?.brand;
    this.productType = data?.productType || 'physical';

    // Inventario
    this.unit = data?.unit || 'unidad';
    this.stock = data?.stock ?? 0;
    this.minStock = data?.minStock ?? 0;
    this.maxStock = data?.maxStock ?? 100;
    this.allowNegativeStock = data?.allowNegativeStock ?? false;

    // Características físicas
    this.weight = data?.weight;
    this.dimensions = data?.dimensions;

    // Multimedia y clasificación
    this.images = data?.images || [];
    this.tags = data?.tags || [];
    this.additionalInfo = data?.additionalInfo;

    // Estado y relaciones
    this.isActive = data?.isActive ?? true;
    this.companyId = data?.companyId || '';

    // Auditoría
    this.createdAt = data?.createdAt;
    this.updatedAt = data?.updatedAt;
  }

  /**
   * Convierte la instancia a un objeto plano para envío al backend
   */
  toCreateDto(): CreateProductDto {
    return {
      sku: this.sku,
      name: this.name,
      description: this.description,
      price: this.price,
      costPrice: this.costPrice,
      category: this.category,
      brand: this.brand,
      productType: this.productType,
      unit: this.unit,
      stock: this.stock,
      minStock: this.minStock,
      maxStock: this.maxStock,
      weight: this.weight,
      dimensions: this.dimensions,
      images: this.images,
      barcode: this.barcode,
      isActive: this.isActive,
      allowNegativeStock: this.allowNegativeStock,
      companyId: this.companyId,
      tags: this.tags,
      additionalInfo: this.additionalInfo,
    };
  }

  /**
   * Calcula el margen de ganancia del producto
   */
  getMargin(): number {
    if (!this.costPrice || this.costPrice === 0) return 0;
    return ((this.price - this.costPrice) / this.costPrice) * 100;
  }

  /**
   * Verifica si el stock está por debajo del mínimo
   */
  isLowStock(): boolean {
    return this.stock < this.minStock;
  }

  /**
   * Verifica si el producto está disponible para venta
   */
  isAvailable(): boolean {
    return this.isActive && (this.allowNegativeStock || this.stock > 0);
  }

  /**
   * Obtiene la primera imagen del producto o un placeholder
   */
  getPrimaryImage(): string {
    return this.images.length > 0 
      ? this.images[0] 
      : 'assets/images/product-placeholder.jpg';
  }
}

export interface UpdateStockDto {
  quantity: number;
  movementType: 'in' | 'out' | 'adjustment';
  reason?: string;
  reference?: string;
}

export interface ProductQueryParams {
  limit?: number;
  offset?: number;
  sortField?: string;
  sortDirection?: 'ASC' | 'DESC';
  search?: string;
  companyId?: string;
  status?: string;
  category?: string;
  brand?: string;
  productType?: string;
  minPrice?: number;
  maxPrice?: number;
  lowStock?: boolean;
  outOfStock?: boolean;
  q?:string
  /** Solo las variantes de este padre */
  parentProductId?: string;
  /** Vista de catálogo: oculta las variantes */
  excludeVariants?: boolean;
  /** Vista de venta/inventario: oculta los productos padre */
  excludeVariantParents?: boolean;
}

export interface PaginatedProductsResponse {
  data: Product[];
  hasNext: boolean;
  offset: number;
  limit: number;
  timestamp: string;
}

export interface ProductChangeEvent {
  product: CreateProductDto;
  isValid: boolean;
}

/**
 * Resumen de producto (GET /products/summary y /products/search/summary)
 */
export interface ProductSummary {
  id: string;
  sku: string;
  name: string;
  price: number;
  status: 'active' | 'inactive' | 'discontinued' | string;
  stock: number;
  hasVariants?: boolean;
  parentProductId?: string | null;
  variantCount?: number;
  variantStock?: number;
}
