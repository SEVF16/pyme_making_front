// products.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { LucideAngularModule, Package, Plus, RefreshCw, Search, Trash2, TriangleAlert } from 'lucide-angular';
import { ProductsService } from '../../services/products/products.service';
import { Product, ProductChangeEvent } from '../../interfaces/product.interfaces';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { ProductFormComponent } from './product-form/product-form.component';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { escapeHtml, statusBadgeHtml } from '../../shared/utils/status-badges';

/** Cantidad de productos que se traen (la tabla pagina y filtra en el cliente) */
const LIMIT = 100;

type ProductFilter = '' | 'physical' | 'service' | 'attention' | 'inactive';
type StockState = 'ok' | 'low' | 'out' | 'none';

const STATUS_LABELS: Record<string, string> = { active: 'Activo', inactive: 'Inactivo', discontinued: 'Descontinuado' };
const STATUS_BADGE: Record<string, string> = { active: 'success', inactive: 'neutral', discontinued: 'warning' };

/** Fila del listado: el producto más lo que se calcula para mostrarlo */
interface ProductRow extends Product {
  isService: boolean;
  isParent: boolean;
  /** Unidades disponibles (en un producto con variantes, la suma de sus variantes) */
  units: number;
  stockState: StockState;
  /** Margen sobre el precio de venta, en %; null si falta el costo */
  marginPct: number | null;
}

@Component({
  selector: 'app-products',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomDataTableComponent,
     LucideAngularModule, ButtonLibComponent, SidebarViewComponent, ProductFormComponent, ToastModule],
  templateUrl: './products.component.html',
  styleUrl: './products.component.scss',
  providers: [MessageService]
})
export class ProductsComponent implements OnInit {
  readonly ProductIcon = Package;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly SearchIcon = Search;
  readonly TrashIcon = Trash2;
  readonly AlertIcon = TriangleAlert;

  readonly products = signal<Product[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly hasMore = signal(false);

  readonly search = signal('');
  readonly category = signal('');
  readonly filter = signal<ProductFilter>('');

  /** Productos con los datos listos para mostrar */
  private readonly rows = computed<ProductRow[]>(() =>
    this.products().map(product => {
      const isService = product.productType === 'service';
      const isParent = !!product.hasVariants;
      const units = isService ? 0 : isParent ? Number(product.variantStock) || 0 : Number(product.stock) || 0;
      const min = Number(product.minStock) || 0;
      const cost = Number(product.costPrice) || 0;
      const price = Number(product.price) || 0;
      let stockState: StockState = 'ok';
      if (isService) stockState = 'none';
      else if (units <= 0) stockState = 'out';
      else if (min > 0 && units <= min) stockState = 'low';
      return {
        ...product,
        isService,
        isParent,
        units,
        stockState,
        marginPct: cost > 0 && price > 0 ? ((price - cost) / price) * 100 : null,
      };
    })
  );

  readonly categories = computed(() =>
    [...new Set(this.rows().map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
  );

  readonly counts = computed(() => {
    const rows = this.rows();
    return {
      all: rows.length,
      physical: rows.filter(p => !p.isService).length,
      service: rows.filter(p => p.isService).length,
      attention: rows.filter(p => p.stockState === 'low' || p.stockState === 'out').length,
      inactive: rows.filter(p => p.status && p.status !== 'active').length,
    };
  });

  /** "Inactivos" solo aparece si hay productos que no están activos (o está elegido) */
  readonly filters = computed<{ value: ProductFilter; label: string; count: number }[]>(() => {
    const c = this.counts();
    const list: { value: ProductFilter; label: string; count: number }[] = [
      { value: '', label: 'Todos', count: c.all },
      { value: 'physical', label: 'Productos', count: c.physical },
      { value: 'service', label: 'Servicios', count: c.service },
      { value: 'attention', label: 'Stock bajo', count: c.attention },
    ];
    if (c.inactive > 0 || this.filter() === 'inactive') list.push({ value: 'inactive', label: 'Inactivos', count: c.inactive });
    return list;
  });

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const category = this.category();
    const filter = this.filter();
    return this.rows().filter(p =>
      (!category || p.category === category) &&
      (filter === '' ||
        (filter === 'physical' && !p.isService) ||
        (filter === 'service' && p.isService) ||
        (filter === 'attention' && (p.stockState === 'low' || p.stockState === 'out')) ||
        (filter === 'inactive' && !!p.status && p.status !== 'active')) &&
      (!term || [p.name, p.sku, p.category, p.brand, p.barcode].some(v => (v || '').toLowerCase().includes(term)))
    );
  });

  readonly hasFilters = computed(() => !!(this.search().trim() || this.category() || this.filter()));

  /** Indicadores sobre todo el catálogo cargado */
  readonly kpis = computed(() => {
    const rows = this.rows();
    const physical = rows.filter(p => !p.isService);
    const withMargin = rows.filter(p => p.marginPct !== null);
    return {
      total: rows.length,
      active: rows.filter(p => !p.status || p.status === 'active').length,
      withVariants: rows.filter(p => p.isParent).length,
      services: rows.length - physical.length,
      inventoryValue: physical.reduce((sum, p) => sum + p.units * (Number(p.costPrice) || 0), 0),
      units: physical.reduce((sum, p) => sum + p.units, 0),
      attention: rows.filter(p => p.stockState === 'low').length + rows.filter(p => p.stockState === 'out').length,
      out: rows.filter(p => p.stockState === 'out').length,
      margin: withMargin.length ? withMargin.reduce((sum, p) => sum + (p.marginPct as number), 0) / withMargin.length : null,
      marginBase: withMargin.length,
    };
  });

  // ===== Eliminación =====
  readonly productToDelete = signal<Product | null>(null);
  readonly deleting = signal(false);

  // ===== Creación =====
  readonly formSidebarConfig: SidebarConfig = { visible: false, position: 'right', size: 'full' };
  readonly formValid = signal(false);
  readonly saving = signal(false);
  private pendingDto: ProductChangeEvent['product'] | null = null;

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'name',
      header: 'Producto',
      customRender: (p: ProductRow) =>
        `<span class="cell-title">${escapeHtml(p.name)}</span>` +
        (p.isParent ? ` <span class="badge neutral">${p.variantCount || 0} ${p.variantCount === 1 ? 'variante' : 'variantes'}</span>` : '') +
        `<span class="cell-sub d-block"><span class="font-mono">${escapeHtml(p.sku)}</span>${p.category ? ' · ' + escapeHtml(p.category) : ''}${p.brand ? ' · ' + escapeHtml(p.brand) : ''}</span>`
    },
    {
      field: 'productType',
      header: 'Tipo',
      width: '110px',
      customRender: (p: ProductRow) =>
        `<span class="badge ${p.isService ? 'info' : 'neutral'}">${p.isService ? 'Servicio' : 'Producto'}</span>`
    },
    {
      field: 'price',
      header: 'Precio',
      width: '170px',
      customRender: (p: ProductRow) => {
        const cost = Number(p.costPrice) || 0;
        return `<span class="cell-title">${this.formatCurrency(p.price)}</span>` +
          (cost > 0
            ? `<span class="cell-sub d-block">Costo ${this.formatCurrency(cost)}${p.marginPct !== null ? ' · ' + Math.round(p.marginPct) + '% margen' : ''}</span>`
            : '');
      }
    },
    {
      field: 'units',
      header: 'Stock',
      width: '170px',
      customRender: (p: ProductRow) => {
        if (p.isService) return `<span class="cell-sub">No lleva stock</span>`;
        const unit = p.unit && p.unit !== 'unidad' ? ' ' + escapeHtml(p.unit) : '';
        const alert = p.stockState === 'out' ? ' <span class="badge danger">Agotado</span>'
          : p.stockState === 'low' ? ' <span class="badge warning">Stock bajo</span>' : '';
        const sub = p.isParent
          ? `en ${p.variantCount || 0} ${p.variantCount === 1 ? 'variante' : 'variantes'}`
          : (Number(p.minStock) > 0 ? `mínimo ${p.minStock}` : '');
        return `<span class="cell-title">${p.units}${unit}</span>${alert}` + (sub ? `<span class="cell-sub d-block">${sub}</span>` : '');
      }
    },
    {
      field: 'status',
      header: 'Estado',
      width: '130px',
      customRender: (p: ProductRow) => {
        const status = p.status || 'active';
        return statusBadgeHtml(STATUS_LABELS[status] || status, STATUS_BADGE[status] || 'neutral');
      }
    },
    {
      field: 'actions',
      header: 'Acciones',
      width: '160px',
      align: 'center',
      actions: [
        {
          label: 'Ver',
          icon: 'eye',
          severity: 'info',
          tooltip: 'Ver ficha del producto',
          command: (rowData) => this.viewProduct(rowData)
        },
        {
          label: 'Historial',
          icon: 'history',
          severity: 'primary',
          tooltip: 'Historial de stock (kardex)',
          command: (rowData) => this.viewHistory(rowData),
          visible: (rowData) => !rowData.isService
        },
        {
          label: 'Eliminar',
          icon: 'delete',
          severity: 'danger',
          tooltip: 'Eliminar producto',
          command: (rowData) => this.confirmDeleteProduct(rowData)
        }
      ]
    }
  ]);

  readonly tableConfig = signal<TableConfig>({
    showPaginator: true,
    rows: 10,
    rowsPerPageOptions: [5, 10, 25, 50],
    responsive: true,
    dataKey: 'id',
    emptyMessage: 'No hay productos con esos filtros',
    tableStyleClass: 'table-hover'
  });

  constructor(
    private productsService: ProductsService,
    private messageService: MessageService,
    private router: Router,
  ) {}

  ngOnInit(): void {
    this.loadProducts();
  }

  loadProducts(): void {
    this.loading.set(true);
    this.error.set(null);

    // Catálogo: productos simples y padres; las variantes se ven en la ficha del padre
    this.productsService.getCatalogPage(LIMIT).subscribe({
      next: (page) => {
        this.products.set(page.result);
        this.hasMore.set(page.hasNext);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'No se pudieron cargar los productos'));
        this.loading.set(false);
      }
    });
  }

  setFilter(value: ProductFilter): void {
    this.filter.set(value);
  }

  clearFilters(): void {
    this.search.set('');
    this.category.set('');
    this.filter.set('');
  }

  /** Abre el kardex del producto: stock por bodega + historial de movimientos */
  viewHistory(rowData: any): void {
    if (!rowData?.id) return;
    if (rowData.hasVariants) {
      this.messageService.add({
        severity: 'info',
        summary: 'Producto con variantes',
        detail: 'El stock se lleva por variante: elige la talla/color en el kardex'
      });
      this.router.navigate(['/inventory/kardex']);
      return;
    }
    this.router.navigate(['/inventory/kardex'], { queryParams: { productId: rowData.id } });
  }

  /** Ficha del producto */
  viewProduct(rowData: any): void {
    if (!rowData?.id) return;
    this.router.navigate(['/products', rowData.id]);
  }

  // ===== Eliminación =====

  confirmDeleteProduct(rowData: any): void {
    this.productToDelete.set(this.products().find(p => p.id === rowData.id) || rowData);
  }

  cancelDelete(): void {
    if (!this.deleting()) this.productToDelete.set(null);
  }

  deleteProduct(): void {
    const product = this.productToDelete();
    if (!product?.id || this.deleting()) return;

    this.deleting.set(true);
    this.productsService.deleteProduct(product.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.productToDelete.set(null);
        this.messageService.add({ severity: 'success', summary: 'Éxito', detail: `Se eliminó "${product.name}"` });
        this.loadProducts();
      },
      error: (error) => {
        this.deleting.set(false);
        this.productToDelete.set(null);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: apiErrorMessage(error, 'No se pudo eliminar el producto')
        });
      }
    });
  }

  // ===== Creación =====

  openFormSidebar(): void {
    this.pendingDto = null;
    this.formValid.set(false);
    this.formSidebarConfig.visible = true;
  }

  closeFormSidebar(): void {
    this.formSidebarConfig.visible = false;
    this.pendingDto = null;
  }

  onProductChange(productEvent: ProductChangeEvent): void {
    this.formValid.set(productEvent.isValid);
    this.pendingDto = productEvent.product;
  }

  saveProduct(): void {
    if (!this.pendingDto || !this.formValid() || this.saving()) return;

    this.saving.set(true);
    // El listado solo crea productos: la edición se hace desde la ficha (/products/:id)
    this.productsService.createProduct(this.pendingDto).subscribe({
      next: () => {
        this.saving.set(false);
        this.messageService.add({ severity: 'success', summary: 'Éxito', detail: 'Producto creado con éxito' });
        this.closeFormSidebar();
        this.loadProducts();
      },
      error: (error) => {
        this.saving.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: apiErrorMessage(error, 'Error al guardar el producto')
        });
      }
    });
  }

  formatCurrency(amount: number | string | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(amount) || 0);
  }
}
