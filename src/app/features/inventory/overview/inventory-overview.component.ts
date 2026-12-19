import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { InputNumberModule } from 'primeng/inputnumber';
import { TooltipModule } from 'primeng/tooltip';
import {
  ArrowDownToLine, ArrowLeftRight, ArrowRight, ArrowUpFromLine, Boxes, CircleCheck, History, LucideAngularModule,
  PackagePlus, PackageX, RefreshCw, Star, TriangleAlert, Warehouse as WarehouseIcon
} from 'lucide-angular';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';

import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { PresetProduct, StockMovementCompletedEvent, StockMovementDialogComponent } from '../shared/stock-movement-dialog.component';
import { InventoryService } from '../../../services/inventory/inventory.service';
import { WarehousesService } from '../../../services/inventory/warehouses.service';
import { InventoryStock, StockOperation, Warehouse, WarehouseStatus } from '../../../interfaces/inventory.interfaces';

type AlertTab = 'low' | 'out';

@Component({
  selector: 'app-inventory-overview',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, ToastModule, InputNumberModule, TooltipModule, LucideAngularModule,
    ButtonLibComponent, StockMovementDialogComponent,
  ],
  templateUrl: './inventory-overview.component.html',
  providers: [MessageService],
})
export class InventoryOverviewComponent implements OnInit {
  readonly BoxesIcon = Boxes;
  readonly WarehouseIcon = WarehouseIcon;
  readonly InIcon = ArrowDownToLine;
  readonly OutIcon = ArrowUpFromLine;
  readonly TransferIcon = ArrowLeftRight;
  readonly ArrowIcon = ArrowRight;
  readonly LowIcon = TriangleAlert;
  readonly OutOfStockIcon = PackageX;
  readonly RestockIcon = PackagePlus;
  readonly HistoryIcon = History;
  readonly RefreshIcon = RefreshCw;
  readonly CheckIcon = CircleCheck;
  readonly StarIcon = Star;

  readonly warehouses = signal<Warehouse[]>([]);
  readonly lowStock = signal<InventoryStock[]>([]);
  readonly outOfStock = signal<InventoryStock[]>([]);
  readonly loading = signal(true);
  readonly loadingAlerts = signal(false);
  readonly error = signal<string | null>(null);
  readonly tab = signal<AlertTab>('low');

  threshold = 10;

  readonly activeWarehouses = computed(() => this.warehouses().filter(w => w.status === WarehouseStatus.ACTIVE));

  /** Stock bajo excluye los que ya están en cero (se muestran en "Sin stock") */
  readonly lowOnly = computed(() => this.lowStock().filter(s => (s.quantity || 0) > 0));

  readonly alertRows = computed(() => (this.tab() === 'low' ? this.lowOnly() : this.outOfStock()));

  readonly quickActions: { op: StockOperation; title: string; text: string; icon: any; tone: string }[] = [
    { op: 'in', title: 'Ingreso', text: 'Compras, devoluciones y ajustes positivos', icon: ArrowDownToLine, tone: 'success' },
    { op: 'out', title: 'Salida', text: 'Ventas, mermas, daños y ajustes negativos', icon: ArrowUpFromLine, tone: 'danger' },
    { op: 'transfer', title: 'Transferencia', text: 'Mueve stock entre tus bodegas', icon: ArrowLeftRight, tone: 'info' },
  ];

  // Diálogo
  dialogVisible = false;
  dialogOperation: StockOperation = 'in';
  dialogProduct: PresetProduct | null = null;
  dialogWarehouseId: string | null = null;

  constructor(
    private inventory: InventoryService,
    private warehousesService: WarehousesService,
    private messageService: MessageService,
    readonly router: Router,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      warehouses: this.warehousesService.getAll(),
      low: this.inventory.getLowStock(this.threshold).pipe(catchError(() => of([] as InventoryStock[]))),
      out: this.inventory.getOutOfStock().pipe(catchError(() => of([] as InventoryStock[]))),
    })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ warehouses, low, out }) => {
          this.warehouses.set(warehouses);
          this.lowStock.set(low);
          this.outOfStock.set(out);
          if (!this.lowOnly().length && out.length) this.tab.set('out');
        },
        error: err => {
          const m = err?.error?.message;
          this.error.set(err?.status === 0
            ? 'No se pudo conectar con el servidor.'
            : (typeof m === 'string' && m) || 'No se pudo cargar el inventario.');
        },
      });
  }

  reloadLowStock(): void {
    const value = Math.max(0, Math.trunc(Number(this.threshold) || 0));
    this.threshold = value;
    this.loadingAlerts.set(true);
    this.inventory.getLowStock(value)
      .pipe(finalize(() => this.loadingAlerts.set(false)))
      .subscribe({
        next: list => this.lowStock.set(list),
        error: () => this.lowStock.set([]),
      });
  }

  // ==================== ACCIONES ====================

  openMovement(operation: StockOperation, stock?: InventoryStock): void {
    if (!this.activeWarehouses().length) {
      this.messageService.add({
        severity: 'info',
        summary: 'Primero crea una bodega',
        detail: 'Necesitas al menos una bodega activa para registrar movimientos.',
        life: 4000,
      });
      this.router.navigate(['/inventory/warehouses']);
      return;
    }

    this.dialogOperation = operation;
    this.dialogProduct = stock?.product ? { id: stock.productId, name: stock.product.name, sku: stock.product.sku } : null;
    this.dialogWarehouseId = stock?.warehouseId ?? null;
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

  openWarehouse(w: Warehouse): void {
    this.router.navigate(['/inventory/warehouses', w.id]);
  }

  openKardex(stock: InventoryStock): void {
    this.router.navigate(['/inventory/kardex'], { queryParams: { productId: stock.productId, warehouseId: stock.warehouseId } });
  }

  warehouseName(stock: InventoryStock): string {
    return stock.warehouse?.name || this.warehouses().find(w => w.id === stock.warehouseId)?.name || '—';
  }
}
