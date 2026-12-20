import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, map, of } from 'rxjs';
import { TooltipModule } from 'primeng/tooltip';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import {
  ArrowLeft, Boxes, ChevronRight, CircleCheck, CircleX, Cloud, History, Image, Info, Layers,
  LucideAngularModule, LucideIconData, Package, Pencil, Ruler, ScanBarcode, Tag, TriangleAlert, Warehouse, Wrench,
} from 'lucide-angular';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { ProductFormComponent } from '../product-form/product-form.component';
import { ProductsService } from '../../../services/products/products.service';
import { InventoryService } from '../../../services/inventory/inventory.service';
import { CreateProductDto, Product, ProductChangeEvent, ProductVariantOption } from '../../../interfaces/product.interfaces';
import { InventoryStock, MOVEMENT_REASON_LABELS, StockMovement } from '../../../interfaces/inventory.interfaces';

type StockState = 'ok' | 'low' | 'out';

interface StockStatus {
  state: StockState;
  label: string;
  badge: 'success' | 'warning' | 'danger';
  icon: LucideIconData;
}

interface MatrixCell {
  variant: Product | null;
  status: StockStatus | null;
}

interface WarehouseRow {
  name: string;
  code?: string;
  quantity: number;
  share: number;
}

const CATEGORY_LABELS: Record<string, string> = {
  electronics: 'Electrónicos',
  clothing: 'Ropa',
};

/** Etiquetas para claves comunes de additionalInfo (el resto se muestra tal cual) */
const INFO_LABELS: Record<string, string> = {
  origin: 'Origen',
  warranty: 'Garantía',
  material: 'Material',
  model: 'Modelo',
  manufacturer: 'Fabricante',
  color: 'Color',
  size: 'Talla',
};

const TYPE_LABELS: Record<string, { label: string; icon: LucideIconData }> = {
  physical: { label: 'Producto físico', icon: Package },
  digital: { label: 'Producto digital', icon: Cloud },
  service: { label: 'Servicio', icon: Wrench },
};

/**
 * Ficha de producto.
 *
 * Las tarjetas aparecen según el caso:
 * - Producto con variantes → matriz y lista de variantes, stock total de las variantes
 * - Variante → producto principal y variantes hermanas
 * - Producto físico (simple o variante) → stock por bodega y últimos movimientos
 * - Servicio / digital → sin tarjetas de inventario
 * - Descripción, características físicas, imágenes, etiquetas e info adicional → solo si tienen datos
 */
@Component({
  selector: 'app-product-detail',
  standalone: true,
  imports: [
    CommonModule, RouterLink, LucideAngularModule, TooltipModule, ToastModule,
    ButtonLibComponent, SidebarViewComponent, ProductFormComponent,
  ],
  templateUrl: './product-detail.component.html',
  styleUrl: './product-detail.component.scss',
  providers: [MessageService],
})
export class ProductDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly productsService = inject(ProductsService);
  private readonly inventoryService = inject(InventoryService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly messageService = inject(MessageService);

  readonly BackIcon = ArrowLeft;
  readonly EditIcon = Pencil;
  readonly KardexIcon = History;
  readonly VariantsIcon = Layers;
  readonly WarehouseIcon = Warehouse;
  readonly AlertIcon = TriangleAlert;
  readonly InfoIcon = Info;
  readonly TagIcon = Tag;
  readonly RulerIcon = Ruler;
  readonly ImageIcon = Image;
  readonly BarcodeIcon = ScanBarcode;
  readonly ChevronIcon = ChevronRight;
  readonly BoxesIcon = Boxes;

  readonly reasonLabels = MOVEMENT_REASON_LABELS as Record<string, string>;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly product = signal<Product | null>(null);
  readonly variants = signal<Product[]>([]);
  readonly parent = signal<Product | null>(null);
  readonly siblings = signal<Product[]>([]);
  readonly warehouseStocks = signal<InventoryStock[]>([]);
  readonly movements = signal<StockMovement[]>([]);
  // ===== Edición (panel lateral dentro de la ficha) =====
  readonly editSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };
  /** Copia del producto que recibe el formulario al abrir el panel */
  readonly editingProduct = signal<Product | null>(null);
  readonly formValid = signal(false);
  readonly saving = signal(false);
  private pendingDto: CreateProductDto | null = null;

  /** Imágenes cuya URL no cargó: se muestra un reemplazo */
  readonly brokenImages = signal<Set<string>>(new Set());

  // ===== Casos =====
  readonly isParent = computed(() => !!this.product()?.hasVariants);
  readonly isVariant = computed(() => !!this.product()?.parentProductId);
  readonly tracksStock = computed(() => this.product()?.productType === 'physical');
  /** Producto con stock propio (no padre): tiene bodegas y kardex */
  readonly hasOwnStock = computed(() => this.tracksStock() && !this.isParent());

  readonly typeInfo = computed(() => TYPE_LABELS[this.product()?.productType || 'physical'] || TYPE_LABELS['physical']);

  readonly statusInfo = computed(() => {
    const p = this.product();
    const status = p?.status ?? (p?.isActive === false ? 'inactive' : 'active');
    if (status === 'discontinued') return { label: 'Descontinuado', badge: 'neutral' };
    if (status === 'inactive' || p?.isActive === false) return { label: 'Inactivo', badge: 'neutral' };
    return { label: 'Activo', badge: 'success' };
  });

  // ===== Precio y rentabilidad =====
  readonly price = computed(() => Number(this.product()?.price) || 0);
  readonly cost = computed(() => {
    const c = this.product()?.costPrice;
    return c === null || c === undefined ? null : Number(c);
  });
  readonly profit = computed(() => (this.cost() === null ? null : this.price() - (this.cost() as number)));
  readonly margin = computed(() => {
    const profit = this.profit();
    return profit === null || this.price() <= 0 ? null : (profit / this.price()) * 100;
  });
  /** Parte del precio que es costo, para la barra costo / ganancia */
  readonly costShare = computed(() => {
    const cost = this.cost();
    if (cost === null || this.price() <= 0) return null;
    return Math.min(100, Math.max(0, (cost / this.price()) * 100));
  });

  /** Padre: rango de precios de sus variantes */
  readonly priceRange = computed(() => {
    const prices = this.variants().map(v => Number(v.price) || 0);
    if (!prices.length) return null;
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return { min, max, same: min === max };
  });

  // ===== Stock =====
  readonly stock = computed(() => {
    if (this.isParent()) return this.variants().reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    return Number(this.product()?.stock) || 0;
  });

  readonly stockStatus = computed<StockStatus | null>(() => {
    const p = this.product();
    if (!p || !this.tracksStock()) return null;
    if (this.isParent()) {
      const out = this.variantsOut();
      const low = this.variantsLow();
      if (this.variants().length && out === this.variants().length) return this.makeStatus('out');
      if (out || low) return this.makeStatus('low');
      return this.makeStatus('ok');
    }
    return this.statusFor(p);
  });

  readonly variantsOut = computed(() => this.variants().filter(v => this.statusFor(v)?.state === 'out').length);
  readonly variantsLow = computed(() => this.variants().filter(v => this.statusFor(v)?.state === 'low').length);

  readonly inventoryValue = computed(() => {
    const items = this.isParent() ? this.variants() : (this.product() ? [this.product() as Product] : []);
    return items.reduce((sum, item) => {
      const unit = item.costPrice !== null && item.costPrice !== undefined ? Number(item.costPrice) : Number(item.price) || 0;
      return sum + (Number(item.stock) || 0) * unit;
    }, 0);
  });
  readonly valuedAtCost = computed(() => {
    const items = this.isParent() ? this.variants() : (this.product() ? [this.product() as Product] : []);
    return items.every(i => i.costPrice !== null && i.costPrice !== undefined);
  });

  /** Medidor contra el stock máximo (solo si está definido) */
  readonly stockMeter = computed(() => {
    const p = this.product();
    const max = Number(p?.maxStock) || 0;
    if (!p || !this.hasOwnStock() || max <= 0) return null;
    const min = Number(p.minStock) || 0;
    return {
      fill: Math.min(100, Math.max(0, (this.stock() / max) * 100)),
      minMark: Math.min(100, (min / max) * 100),
      max,
      min,
    };
  });

  readonly warehouseRows = computed<WarehouseRow[]>(() => {
    const rows = this.warehouseStocks()
      .map(s => ({ name: s.warehouse?.name || 'Bodega', code: s.warehouse?.code, quantity: Number(s.quantity) || 0 }))
      .sort((a, b) => b.quantity - a.quantity);
    const top = Math.max(1, ...rows.map(r => r.quantity));
    return rows.map(r => ({ ...r, share: Math.max(0, (r.quantity / top) * 100) }));
  });

  // ===== Variantes =====
  readonly options = computed<ProductVariantOption[]>(() => {
    const own = this.product()?.variantOptions;
    if (own?.length) return own;
    return this.parent()?.variantOptions || [];
  });

  /** Matriz de stock cuando hay exactamente dos atributos (ej: Talla × Color) */
  readonly matrix = computed(() => {
    const options = this.product()?.variantOptions || [];
    if (!this.isParent() || options.length !== 2) return null;
    const [rowsOpt, colsOpt] = options;
    const rows = rowsOpt.values.map(rowValue => ({
      value: rowValue,
      cells: colsOpt.values.map<MatrixCell>(colValue => {
        const variant = this.variants().find(v =>
          this.sameValue(this.attr(v, rowsOpt.name), rowValue) && this.sameValue(this.attr(v, colsOpt.name), colValue)
        ) || null;
        return { variant, status: variant ? this.statusFor(variant) : null };
      }),
    }));
    return { rowsName: rowsOpt.name, colsName: colsOpt.name, cols: colsOpt.values, rows };
  });

  readonly attributeEntries = computed(() => {
    const attrs = this.product()?.variantAttributes || {};
    const order = this.options().map(o => o.name);
    return Object.entries(attrs).sort(([a], [b]) => {
      const ia = order.findIndex(n => n.toLowerCase() === a.toLowerCase());
      const ib = order.findIndex(n => n.toLowerCase() === b.toLowerCase());
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  });

  // ===== Datos opcionales =====
  readonly hasPhysicalInfo = computed(() => {
    const p = this.product();
    return !!p && (Number(p.weight) > 0 || !!p.dimensions);
  });
  readonly additionalEntries = computed(() =>
    Object.entries(this.product()?.additionalInfo || {}).filter(([, v]) => v !== null && v !== undefined && v !== '')
  );

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const id = params.get('id');
      if (id) this.load(id);
    });
  }

  load(id: string = this.product()?.id || this.route.snapshot.paramMap.get('id') || ''): void {
    if (!id) return;
    this.loading.set(true);
    this.error.set(null);
    this.variants.set([]);
    this.parent.set(null);
    this.siblings.set([]);
    this.warehouseStocks.set([]);
    this.movements.set([]);

    this.productsService.getProductById(id).subscribe({
      next: response => {
        const product = this.normalize(response.data);
        this.product.set(product);
        this.loadRelated(product);
      },
      error: err => {
        this.loading.set(false);
        this.product.set(null);
        this.error.set(err?.status === 404 ? 'El producto no existe o fue eliminado.' : 'No se pudo cargar el producto.');
      },
    });
  }

  /** Carga en paralelo solo lo que este tipo de producto necesita */
  private loadRelated(product: Product): void {
    const id = product.id as string;
    const tracksStock = product.productType === 'physical';
    const empty = <T>(): T[] => [];

    forkJoin({
      variants: product.hasVariants
        ? this.productsService.getProductVariants(id).pipe(catchError(() => of(empty<Product>())))
        : of(empty<Product>()),
      parent: product.parentProductId
        ? this.productsService.getProductById(product.parentProductId).pipe(map(r => this.normalize(r.data)), catchError(() => of(null)))
        : of(null),
      siblings: product.parentProductId
        ? this.productsService.getProductVariants(product.parentProductId).pipe(catchError(() => of(empty<Product>())))
        : of(empty<Product>()),
      stocks: tracksStock && !product.hasVariants
        ? this.inventoryService.getProductStockByWarehouse(id).pipe(catchError(() => of(empty<InventoryStock>())))
        : of(empty<InventoryStock>()),
      movements: tracksStock && !product.hasVariants
        ? this.inventoryService.getProductHistory(id, undefined, 6).pipe(catchError(() => of(empty<StockMovement>())))
        : of(empty<StockMovement>()),
    }).subscribe(result => {
      this.variants.set(result.variants);
      this.parent.set(result.parent);
      this.siblings.set(result.siblings);
      this.warehouseStocks.set(result.stocks);
      this.movements.set(result.movements.slice(0, 6));
      this.loading.set(false);
    });
  }

  // ===== Navegación =====
  back(): void {
    this.router.navigate(['/products']);
  }

  // ===== Edición =====
  edit(): void {
    const product = this.product();
    if (!product) return;
    this.pendingDto = null;
    this.formValid.set(false);
    this.editingProduct.set({ ...product });
    this.editSidebar.visible = true;
  }

  closeEditor(): void {
    this.editSidebar.visible = false;
    this.editingProduct.set(null);
    this.pendingDto = null;
  }

  onProductChange(event: ProductChangeEvent): void {
    this.pendingDto = event.product;
    this.formValid.set(event.isValid);
  }

  save(): void {
    const id = this.product()?.id;
    if (!id || !this.pendingDto || !this.formValid() || this.saving()) return;

    this.saving.set(true);
    this.productsService.updateProductWithVariants(id, this.pendingDto).subscribe({
      next: () => {
        this.saving.set(false);
        this.closeEditor();
        this.messageService.add({ severity: 'success', summary: 'Producto actualizado', detail: 'Los cambios se guardaron.' });
        this.load(id);
      },
      error: err => {
        this.saving.set(false);
        const message = err?.error?.message;
        this.messageService.add({
          severity: 'error',
          summary: 'No se pudo guardar',
          detail: Array.isArray(message) ? message.join('. ') : (message || 'Error al guardar el producto'),
        });
      },
    });
  }

  openKardex(): void {
    const id = this.product()?.id;
    if (id) this.router.navigate(['/inventory/kardex'], { queryParams: { productId: id } });
  }

  openProduct(product: Product | null | undefined): void {
    if (product?.id) this.router.navigate(['/products', product.id]);
  }

  markBroken(url: string): void {
    this.brokenImages.update(set => new Set(set).add(url));
  }

  // ===== Helpers de vista =====
  statusFor(product: Product): StockStatus | null {
    if (product.productType !== 'physical' || product.hasVariants) return null;
    const stock = Number(product.stock) || 0;
    const min = Number(product.minStock) || 0;
    if (stock <= 0) return this.makeStatus('out');
    if (stock <= min) return this.makeStatus('low');
    return this.makeStatus('ok');
  }

  private makeStatus(state: StockState): StockStatus {
    switch (state) {
      case 'out': return { state, label: 'Sin stock', badge: 'danger', icon: CircleX };
      case 'low': return { state, label: 'Stock bajo', badge: 'warning', icon: TriangleAlert };
      default: return { state, label: 'En stock', badge: 'success', icon: CircleCheck };
    }
  }

  variantLabel(variant: Product): string {
    const options = this.options();
    const attrs = variant.variantAttributes || {};
    const values = options.length
      ? options.map(o => this.attr(variant, o.name)).filter(Boolean)
      : Object.values(attrs);
    return values.join(' / ') || variant.name;
  }

  variantStatusLabel(variant: Product): string {
    if (variant.status === 'inactive' || variant.isActive === false) return 'Inactiva';
    return 'Activa';
  }

  infoLabel(key: string): string {
    return INFO_LABELS[key.toLowerCase()] || key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
  }

  categoryLabel(category?: string): string {
    if (!category) return '—';
    return CATEGORY_LABELS[category] || category;
  }

  movementSign(m: StockMovement): string {
    return m.quantity > 0 ? `+${this.formatQty(m.quantity)}` : this.formatQty(m.quantity);
  }

  formatCurrency(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(value);
  }

  formatQty(value: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(Number(value) || 0);
  }

  formatPercent(value: number | null): string {
    if (value === null) return '—';
    return `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 }).format(value)}%`;
  }

  formatDate(value: string | Date | null | undefined): string {
    if (!value) return '—';
    const date = new Date(value);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  }

  formatDateTime(value: string | Date | null | undefined): string {
    if (!value) return '—';
    const date = new Date(value);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
  }

  private attr(product: Product, name: string): string {
    const entry = Object.entries(product.variantAttributes || {}).find(([k]) => k.toLowerCase() === name.toLowerCase());
    return entry ? String(entry[1]) : '';
  }

  private sameValue(a: string, b: string): boolean {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
  }

  /** La API devuelve los decimales como string */
  private normalize(product: Product): Product {
    return {
      ...product,
      price: Number(product.price) || 0,
      costPrice: product.costPrice !== null && product.costPrice !== undefined ? Number(product.costPrice) : undefined,
      stock: Number(product.stock) || 0,
      weight: product.weight !== null && product.weight !== undefined ? Number(product.weight) : undefined,
    };
  }
}
