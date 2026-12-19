import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { DropdownModule } from 'primeng/dropdown';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { ButtonModule } from 'primeng/button';
import {
  ArrowDownToLine, ArrowLeftRight, ArrowRight, ArrowUpFromLine, CircleAlert, LucideAngularModule
} from 'lucide-angular';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

import { ProductPickerComponent } from './product-picker.component';
import { InventoryService } from '../../../services/inventory/inventory.service';
import { WarehousesService } from '../../../services/inventory/warehouses.service';
import { ProductSummary } from '../../../interfaces/product.interfaces';
import {
  INBOUND_REASONS,
  InventoryStock,
  MovementReason,
  OUTBOUND_REASONS,
  StockOperation,
  Warehouse,
  WarehouseStatus,
} from '../../../interfaces/inventory.interfaces';

export interface StockMovementCompletedEvent {
  operation: StockOperation;
  productId: string;
  warehouseIds: string[];
}

/** Producto mínimo que el diálogo necesita para prellenarse */
export type PresetProduct = Pick<ProductSummary, 'id' | 'name' | 'sku'> & Partial<ProductSummary>;

const OPERATION_META: Record<StockOperation, { title: string; subtitle: string; action: string; success: string }> = {
  in: {
    title: 'Ingreso de stock',
    subtitle: 'Registra la entrada de productos a una bodega',
    action: 'Registrar ingreso',
    success: 'Ingreso registrado',
  },
  out: {
    title: 'Salida de stock',
    subtitle: 'Registra la salida de productos desde una bodega',
    action: 'Registrar salida',
    success: 'Salida registrada',
  },
  transfer: {
    title: 'Transferencia entre bodegas',
    subtitle: 'Mueve unidades de una bodega a otra',
    action: 'Transferir',
    success: 'Transferencia realizada',
  },
};

@Component({
  selector: 'app-stock-movement-dialog',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    DialogModule,
    DropdownModule,
    InputNumberModule,
    InputTextModule,
    InputTextareaModule,
    ButtonModule,
    LucideAngularModule,
    ProductPickerComponent,
  ],
  templateUrl: './stock-movement-dialog.component.html',
})
export class StockMovementDialogComponent implements OnChanges {
  readonly InIcon = ArrowDownToLine;
  readonly OutIcon = ArrowUpFromLine;
  readonly TransferIcon = ArrowLeftRight;
  readonly ArrowIcon = ArrowRight;
  readonly AlertIcon = CircleAlert;

  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();

  /** Operación inicial al abrir */
  @Input() operation: StockOperation = 'in';
  /** Producto preseleccionado (opcional) */
  @Input() product: PresetProduct | null = null;
  /** Bodega origen preseleccionada (opcional) */
  @Input() warehouseId: string | null = null;
  /** Bloquea el cambio de producto (p.ej. desde el kardex) */
  @Input() lockProduct = false;

  @Output() completed = new EventEmitter<StockMovementCompletedEvent>();

  readonly op = signal<StockOperation>('in');
  readonly meta = computed(() => OPERATION_META[this.op()]);
  readonly warehouses = signal<Warehouse[]>([]);
  readonly loadingWarehouses = signal(false);
  readonly productStocks = signal<InventoryStock[]>([]);
  readonly loadingStock = signal(false);
  readonly saving = signal(false);
  readonly errorMessage = signal<string | null>(null);

  selectedProduct: PresetProduct | null = null;

  readonly inboundReasons = INBOUND_REASONS;
  readonly outboundReasons = OUTBOUND_REASONS;

  form: FormGroup;

  readonly operations: { value: StockOperation; label: string; icon: any }[] = [
    { value: 'in', label: 'Ingreso', icon: ArrowDownToLine },
    { value: 'out', label: 'Salida', icon: ArrowUpFromLine },
    { value: 'transfer', label: 'Transferencia', icon: ArrowLeftRight },
  ];

  constructor(
    private fb: FormBuilder,
    private inventoryService: InventoryService,
    private warehousesService: WarehousesService
  ) {
    this.form = this.fb.group({
      warehouseId: [null, Validators.required],
      toWarehouseId: [null],
      quantity: [null, [Validators.required, Validators.min(1)]],
      reason: [MovementReason.PURCHASE],
      unitCost: [null, [Validators.min(0)]],
      reference: ['', [Validators.maxLength(100)]],
      notes: ['', [Validators.maxLength(500)]],
    });

    this.form.get('warehouseId')!.valueChanges.subscribe(() => this.errorMessage.set(null));
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible'] && this.visible) {
      this.open();
    }
  }

  // ==================== APERTURA / CIERRE ====================

  private open(): void {
    this.errorMessage.set(null);
    this.saving.set(false);
    this.selectedProduct = this.product ? { ...this.product } : null;
    this.productStocks.set([]);

    this.form.reset({
      warehouseId: this.warehouseId,
      toWarehouseId: null,
      quantity: null,
      reason: null,
      unitCost: null,
      reference: '',
      notes: '',
    });

    this.setOperation(this.operation, true);
    this.loadWarehouses();

    if (this.selectedProduct) {
      this.loadProductStock(this.selectedProduct.id);
    }
  }

  close(): void {
    this.visible = false;
    this.visibleChange.emit(false);
  }

  private loadWarehouses(): void {
    this.loadingWarehouses.set(true);
    this.warehousesService.getActive()
      .pipe(finalize(() => this.loadingWarehouses.set(false)))
      .subscribe({
        next: list => {
          const active = list.filter(w => w.status === WarehouseStatus.ACTIVE);
          this.warehouses.set(active);

          // Preseleccionar la bodega por defecto si no vino una
          if (!this.form.value.warehouseId) {
            const def = active.find(w => w.isDefault) || active[0];
            if (def) this.form.patchValue({ warehouseId: def.id });
          }
        },
        error: () => this.errorMessage.set('No se pudieron cargar las bodegas'),
      });
  }

  // ==================== OPERACIÓN ====================

  setOperation(op: StockOperation, initial = false): void {
    this.op.set(op);
    if (!initial) this.errorMessage.set(null);

    const toCtrl = this.form.get('toWarehouseId')!;
    const reasonCtrl = this.form.get('reason')!;

    if (op === 'transfer') {
      toCtrl.setValidators([Validators.required]);
      reasonCtrl.clearValidators();
      reasonCtrl.setValue(null);
    } else {
      toCtrl.clearValidators();
      toCtrl.setValue(null);
      reasonCtrl.setValidators([Validators.required]);
      reasonCtrl.setValue(op === 'in' ? MovementReason.PURCHASE : MovementReason.SALE);
    }

    toCtrl.updateValueAndValidity({ emitEvent: false });
    reasonCtrl.updateValueAndValidity({ emitEvent: false });
  }

  onProductChange(product: ProductSummary | null): void {
    this.selectedProduct = product;
    this.errorMessage.set(null);
    this.productStocks.set([]);
    if (product?.id) {
      this.loadProductStock(product.id);
    }
  }

  private loadProductStock(productId: string): void {
    this.loadingStock.set(true);
    this.inventoryService.getProductStockByWarehouse(productId)
      .pipe(finalize(() => this.loadingStock.set(false)))
      .subscribe({
        next: stocks => this.productStocks.set(stocks),
        error: () => this.productStocks.set([]),
      });
  }

  // ==================== DERIVADOS ====================

  get destinationOptions(): Warehouse[] {
    const from = this.form.value.warehouseId;
    return this.warehouses().filter(w => w.id !== from);
  }

  stockIn(warehouseId: string | null): number {
    if (!warehouseId) return 0;
    const stock = this.productStocks().find(s => s.warehouseId === warehouseId);
    return stock ? this.inventoryService.available(stock) : 0;
  }

  get productTotal(): number {
    return this.productStocks().reduce((sum, s) => sum + (s.quantity || 0), 0);
  }

  get sourceAvailable(): number {
    return this.stockIn(this.form.value.warehouseId);
  }

  get quantity(): number {
    return Number(this.form.value.quantity) || 0;
  }

  get exceedsAvailable(): boolean {
    return this.op() !== 'in' && !!this.selectedProduct && !this.loadingStock() && this.quantity > this.sourceAvailable;
  }

  get resultingSource(): number {
    return this.op() === 'in'
      ? this.sourceAvailable + this.quantity
      : this.sourceAvailable - this.quantity;
  }

  get resultingDestination(): number {
    return this.stockIn(this.form.value.toWarehouseId) + this.quantity;
  }

  warehouseName(id: string | null): string {
    return this.warehouses().find(w => w.id === id)?.name || '—';
  }

  get canSubmit(): boolean {
    return !!this.selectedProduct && this.form.valid && !this.exceedsAvailable && !this.saving();
  }

  // ==================== GUARDAR ====================

  submit(): void {
    this.form.markAllAsTouched();
    if (!this.canSubmit || !this.selectedProduct) return;

    const v = this.form.value;
    const productId = this.selectedProduct.id;
    const quantity = Math.trunc(Number(v.quantity));
    const op = this.op();

    this.saving.set(true);
    this.errorMessage.set(null);

    const request$: Observable<unknown> =
      op === 'in'
        ? this.inventoryService.addStock({
            productId,
            warehouseId: v.warehouseId,
            quantity,
            reason: v.reason,
            reference: v.reference,
            notes: v.notes,
            unitCost: v.unitCost ?? undefined,
          })
        : op === 'out'
          ? this.inventoryService.removeStock({
              productId,
              warehouseId: v.warehouseId,
              quantity,
              reason: v.reason,
              reference: v.reference,
              notes: v.notes,
            })
          : this.inventoryService.transferStock({
              productId,
              fromWarehouseId: v.warehouseId,
              toWarehouseId: v.toWarehouseId,
              quantity,
              reference: v.reference,
              notes: v.notes,
            });

    request$.pipe(finalize(() => this.saving.set(false))).subscribe({
      next: () => {
        this.completed.emit({
          operation: op,
          productId,
          warehouseIds: [v.warehouseId, v.toWarehouseId].filter(Boolean),
        });
        this.close();
      },
      error: (error: any) => this.errorMessage.set(this.extractError(error)),
    });
  }

  private extractError(error: any): string {
    if (error?.status === 0) {
      return 'No se pudo conectar con el servidor.';
    }
    const message = error?.error?.message;
    if (Array.isArray(message)) return message.join('. ');
    if (typeof message === 'string' && message) {
      if (/insuficiente/i.test(message)) {
        return 'Stock insuficiente en la bodega de origen para completar la operación.';
      }
      return message;
    }
    return 'No se pudo registrar el movimiento. Intenta nuevamente.';
  }

  isInvalid(control: string): boolean {
    const c = this.form.get(control);
    return !!c && c.invalid && (c.touched || c.dirty);
  }
}
