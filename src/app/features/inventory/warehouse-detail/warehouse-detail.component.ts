import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import {
  ArrowDownToLine, ArrowLeft, ArrowLeftRight, ArrowUpFromLine, Boxes, Coins, History, LucideAngularModule,
  MapPin, Package, PackageX, RefreshCw, Search, Star, TriangleAlert, Warehouse as WarehouseIcon
} from 'lucide-angular';
import { forkJoin } from 'rxjs';
import { finalize } from 'rxjs/operators';

import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { PresetProduct, StockMovementCompletedEvent, StockMovementDialogComponent } from '../shared/stock-movement-dialog.component';
import { WarehousesService } from '../../../services/inventory/warehouses.service';
import { InventoryService } from '../../../services/inventory/inventory.service';
import {
  InventoryStock, StockLevel, StockOperation, Warehouse, WAREHOUSE_STATUS_LABELS, WarehouseStatus
} from '../../../interfaces/inventory.interfaces';

type LevelFilter = 'all' | 'low' | 'out';

@Component({
  selector: 'app-warehouse-detail',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, ToastModule, TooltipModule, LucideAngularModule,
    ButtonLibComponent, StockMovementDialogComponent,
  ],
  templateUrl: './warehouse-detail.component.html',
  providers: [MessageService],
})
export class WarehouseDetailComponent implements OnInit {
  readonly BackIcon = ArrowLeft;
  readonly WarehouseIcon = WarehouseIcon;
  readonly InIcon = ArrowDownToLine;
  readonly OutIcon = ArrowUpFromLine;
  readonly TransferIcon = ArrowLeftRight;
  readonly HistoryIcon = History;
  readonly PackageIcon = Package;
  readonly BoxesIcon = Boxes;
  readonly CoinsIcon = Coins;
  readonly OutOfStockIcon = PackageX;
  readonly AlertIcon = TriangleAlert;
  readonly SearchIcon = Search;
  readonly MapPinIcon = MapPin;
  readonly StarIcon = Star;
  readonly RefreshIcon = RefreshCw;

  readonly statusLabels = WAREHOUSE_STATUS_LABELS;

  readonly warehouse = signal<Warehouse | null>(null);
  readonly stocks = signal<InventoryStock[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly levelFilter = signal<LevelFilter>('all');

  readonly summary = computed(() => {
    const list = this.stocks();
    let units = 0;
    let value = 0;
    let low = 0;
    let out = 0;
    list.forEach(s => {
      units += s.quantity || 0;
      value += this.inventory.value(s);
      const level = this.inventory.level(s);
      if (level === 'low') low++;
      if (level === 'out' || level === 'negative') out++;
    });
    const capacity = this.warehouse()?.capacity || 0;
    return {
      products: list.filter(s => (s.quantity || 0) > 0).length,
      units,
      value,
      low,
      out,
      capacity,
      usage: capacity > 0 ? Math.min(Math.round((units / capacity) * 100), 100) : null,
    };
  });

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const level = this.levelFilter();

    return this.stocks()
      .filter(s => {
        const l = this.inventory.level(s);
        if (level === 'low' && l !== 'low') return false;
        if (level === 'out' && l !== 'out' && l !== 'negative') return false;
        if (!term) return true;
        return [s.product?.name, s.product?.sku, s.product?.barcode]
          .some(v => (v || '').toLowerCase().includes(term));
      })
      .sort((a, b) => (a.product?.name || '').localeCompare(b.product?.name || '', 'es'));
  });

  // Diálogo de movimientos
  dialogVisible = false;
  dialogOperation: StockOperation = 'in';
  dialogProduct: PresetProduct | null = null;

  private warehouseId = '';

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private warehousesService: WarehousesService,
    readonly inventory: InventoryService,
    private messageService: MessageService,
  ) {}

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      this.warehouseId = params.get('id') || '';
      this.load();
    });
  }

  load(): void {
    if (!this.warehouseId) return;
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      warehouse: this.warehousesService.getById(this.warehouseId),
      stocks: this.inventory.getWarehouseStock(this.warehouseId),
    })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ warehouse, stocks }) => {
          this.warehouse.set(warehouse);
          this.stocks.set(stocks);
        },
        error: err => {
          const m = err?.error?.message;
          this.error.set(err?.status === 404 ? 'La bodega no existe o fue eliminada.' : (typeof m === 'string' && m) || 'No se pudo cargar la bodega.');
        },
      });
  }

  back(): void {
    this.router.navigate(['/inventory/warehouses']);
  }

  isActive(): boolean {
    return this.warehouse()?.status === WarehouseStatus.ACTIVE;
  }

  level(s: InventoryStock): StockLevel {
    return this.inventory.level(s);
  }

  levelLabel(level: StockLevel): string {
    return { ok: 'Disponible', low: 'Stock bajo', out: 'Sin stock', negative: 'Negativo' }[level];
  }

  levelClass(level: StockLevel): string {
    return { ok: 'success', low: 'warning', out: 'danger', negative: 'danger' }[level];
  }

  /** % de llenado relativo al stock máximo del producto (para la barra) */
  fill(s: InventoryStock): number {
    const max = s.product?.maxStock || Math.max((s.product?.minStock || 0) * 3, 1);
    return Math.max(4, Math.min(100, Math.round(((s.quantity || 0) / max) * 100)));
  }

  // ==================== MOVIMIENTOS ====================

  openMovement(operation: StockOperation, stock?: InventoryStock): void {
    this.dialogOperation = operation;
    this.dialogProduct = stock?.product
      ? { id: stock.productId, name: stock.product.name, sku: stock.product.sku }
      : null;
    this.dialogVisible = true;
  }

  onMovementCompleted(event: StockMovementCompletedEvent): void {
    const labels: Record<StockOperation, string> = {
      in: 'Ingreso registrado',
      out: 'Salida registrada',
      transfer: 'Transferencia realizada',
    };
    this.messageService.add({ severity: 'success', summary: labels[event.operation], detail: 'El inventario se actualizó correctamente.', life: 3000 });
    this.load();
  }

  openKardex(stock: InventoryStock): void {
    this.router.navigate(['/inventory/kardex'], {
      queryParams: { productId: stock.productId, warehouseId: stock.warehouseId },
    });
  }
}
