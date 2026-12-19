import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { DropdownModule } from 'primeng/dropdown';
import { TooltipModule } from 'primeng/tooltip';
import {
  ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Boxes, History, LucideAngularModule, PackageSearch, Plus, RefreshCw,
  TriangleAlert, Warehouse as WarehouseIcon
} from 'lucide-angular';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';

import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { ProductPickerComponent } from '../shared/product-picker.component';
import { PresetProduct, StockMovementCompletedEvent, StockMovementDialogComponent } from '../shared/stock-movement-dialog.component';
import { InventoryService } from '../../../services/inventory/inventory.service';
import { WarehousesService } from '../../../services/inventory/warehouses.service';
import { ProductsService } from '../../../services/products/products.service';
import { ProductSummary } from '../../../interfaces/product.interfaces';
import {
  InventoryStock, MOVEMENT_REASON_LABELS, MovementType, StockMovement, StockOperation, Warehouse
} from '../../../interfaces/inventory.interfaces';

@Component({
  selector: 'app-product-kardex',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, ToastModule, DropdownModule, TooltipModule, LucideAngularModule,
    ButtonLibComponent, ProductPickerComponent, StockMovementDialogComponent,
  ],
  templateUrl: './product-kardex.component.html',
  providers: [MessageService],
})
export class ProductKardexComponent implements OnInit {
  readonly HistoryIcon = History;
  readonly SearchIcon = PackageSearch;
  readonly WarehouseIcon = WarehouseIcon;
  readonly BoxesIcon = Boxes;
  readonly PlusIcon = Plus;
  readonly InIcon = ArrowDownLeft;
  readonly OutIcon = ArrowUpRight;
  readonly TransferIcon = ArrowLeftRight;
  readonly RefreshIcon = RefreshCw;
  readonly AlertIcon = TriangleAlert;

  readonly reasonLabels = MOVEMENT_REASON_LABELS;
  readonly limits = [
    { label: 'Últimos 50', value: 50 },
    { label: 'Últimos 100', value: 100 },
    { label: 'Últimos 250', value: 250 },
    { label: 'Últimos 500', value: 500 },
  ];

  product: ProductSummary | null = null;
  /** '' = todas las bodegas */
  warehouseFilter = '';
  limit = 100;

  readonly warehouses = signal<Warehouse[]>([]);
  readonly stocks = signal<InventoryStock[]>([]);
  readonly movements = signal<StockMovement[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly totals = computed(() => {
    const stocks = this.stocks();
    const movements = this.movements();
    return {
      stock: stocks.reduce((sum, s) => sum + (s.quantity || 0), 0),
      reserved: stocks.reduce((sum, s) => sum + (s.reservedQuantity || 0), 0),
      warehouses: stocks.filter(s => (s.quantity || 0) > 0).length,
      inbound: movements.filter(m => m.quantity > 0).reduce((sum, m) => sum + m.quantity, 0),
      outbound: movements.filter(m => m.quantity < 0).reduce((sum, m) => sum + Math.abs(m.quantity), 0),
    };
  });

  readonly warehouseOptions = computed(() => [
    { label: 'Todas las bodegas', value: '' },
    ...this.warehouses().map(w => ({ label: w.name, value: w.id })),
  ]);

  // Diálogo
  dialogVisible = false;
  dialogOperation: StockOperation = 'in';

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private inventory: InventoryService,
    private warehousesService: WarehousesService,
    private productsService: ProductsService,
    private messageService: MessageService,
  ) {}

  ngOnInit(): void {
    this.warehousesService.getAll().subscribe({
      next: list => this.warehouses.set(list),
      error: () => this.warehouses.set([]),
    });

    const params = this.route.snapshot.queryParamMap;
    const productId = params.get('productId');
    this.warehouseFilter = params.get('warehouseId') || '';

    if (productId) {
      this.loadProductById(productId);
    }
  }

  // ==================== SELECCIÓN ====================

  private loadProductById(productId: string): void {
    this.loading.set(true);
    this.productsService.getProductById(productId).subscribe({
      next: response => {
        const p: any = response?.data;
        if (p) {
          this.product = { id: p.id, name: p.name, sku: p.sku, price: p.price, status: p.status, stock: p.stock };
          this.loadKardex();
        } else {
          this.loading.set(false);
        }
      },
      error: () => {
        this.loading.set(false);
        this.error.set('No se encontró el producto solicitado.');
      },
    });
  }

  onProductChange(product: ProductSummary | null): void {
    this.product = product;
    this.syncUrl();
    if (product) {
      this.loadKardex();
    } else {
      this.stocks.set([]);
      this.movements.set([]);
    }
  }

  onFilterChange(): void {
    this.syncUrl();
    if (this.product) this.loadKardex();
  }

  private syncUrl(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { productId: this.product?.id || null, warehouseId: this.warehouseFilter || null },
      replaceUrl: true,
    });
  }

  loadKardex(): void {
    if (!this.product) return;
    const productId = this.product.id;

    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      stocks: this.inventory.getProductStockByWarehouse(productId),
      movements: this.inventory.getProductHistory(productId, this.warehouseFilter || undefined, this.limit),
    })
      .pipe(
        catchError(err => {
          const m = err?.error?.message;
          this.error.set((typeof m === 'string' && m) || 'No se pudo cargar el kardex del producto.');
          return of({ stocks: [] as InventoryStock[], movements: [] as StockMovement[] });
        }),
        finalize(() => this.loading.set(false))
      )
      .subscribe(({ stocks, movements }) => {
        this.stocks.set([...stocks].sort((a, b) => (b.quantity || 0) - (a.quantity || 0)));
        this.movements.set(movements);
      });
  }

  // ==================== PRESENTACIÓN ====================

  warehouseName(id: string | null | undefined): string {
    if (!id) return '—';
    return this.warehouses().find(w => w.id === id)?.name
      || this.stocks().find(s => s.warehouseId === id)?.warehouse?.name
      || 'Bodega';
  }

  stockShare(s: InventoryStock): number {
    const total = this.totals().stock;
    return total > 0 ? Math.max(3, Math.round(((s.quantity || 0) / total) * 100)) : 0;
  }

  movementKind(m: StockMovement): 'in' | 'out' | 'transfer-in' | 'transfer-out' {
    if (m.type === MovementType.TRANSFER) return m.quantity >= 0 ? 'transfer-in' : 'transfer-out';
    return m.quantity >= 0 ? 'in' : 'out';
  }

  movementLabel(m: StockMovement): string {
    switch (this.movementKind(m)) {
      case 'in': return 'Entrada';
      case 'out': return 'Salida';
      case 'transfer-in': return 'Transf. entrada';
      case 'transfer-out': return 'Transf. salida';
    }
  }

  movementClass(m: StockMovement): string {
    const kind = this.movementKind(m);
    return kind === 'in' ? 'success' : kind === 'out' ? 'danger' : 'info';
  }

  movementIcon(m: StockMovement): any {
    const kind = this.movementKind(m);
    return kind === 'in' ? this.InIcon : kind === 'out' ? this.OutIcon : this.TransferIcon;
  }

  /** Para transferencias muestra el origen/destino */
  counterpart(m: StockMovement): string | null {
    if (m.type !== MovementType.TRANSFER || !m.destinationWarehouseId) return null;
    const name = this.warehouseName(m.destinationWarehouseId);
    return m.quantity >= 0 ? `desde ${name}` : `hacia ${name}`;
  }

  // ==================== MOVIMIENTOS ====================

  get presetProduct(): PresetProduct | null {
    return this.product ? { id: this.product.id, name: this.product.name, sku: this.product.sku } : null;
  }

  openMovement(operation: StockOperation): void {
    this.dialogOperation = operation;
    this.dialogVisible = true;
  }

  onMovementCompleted(event: StockMovementCompletedEvent): void {
    const labels: Record<StockOperation, string> = {
      in: 'Ingreso registrado',
      out: 'Salida registrada',
      transfer: 'Transferencia realizada',
    };
    this.messageService.add({ severity: 'success', summary: labels[event.operation], detail: 'El kardex se actualizó.', life: 3000 });
    this.loadKardex();
  }
}
