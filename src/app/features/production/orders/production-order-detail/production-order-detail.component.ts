// production-order-detail.component.ts
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { MessageService } from 'primeng/api';
import {
  LucideAngularModule,
  ArrowLeft,
  Factory,
  CircleCheck,
  Play,
  Ban,
  CircleAlert,
  Check,
  X,
  History
} from 'lucide-angular';

import { ProductionService } from '../../../../services/production/production.service';
import { InventoryService } from '../../../../services/inventory/inventory.service';
import {
  ProductionOrderResponseDto,
  PRODUCTION_ORDER_STATUS_LABELS,
  PRODUCTION_ORDER_STATUS_BADGE,
  canPerformAction,
  shortOrderCode
} from '../../../../interfaces/production.interfaces';
import { ButtonLibComponent } from '../../../../shared/components/buttonlib/button-lib.component';
import { apiErrorMessage } from '../../../../shared/utils/http-error.util';

type OrderAction = 'confirm' | 'start' | 'execute' | 'cancel';

const round3 = (value: number) => Math.round(value * 1000) / 1000;

@Component({
  selector: 'app-production-order-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ToastModule, TooltipModule, InputTextareaModule, LucideAngularModule, ButtonLibComponent],
  providers: [MessageService],
  templateUrl: './production-order-detail.component.html',
  styleUrl: './production-order-detail.component.scss'
})
export class ProductionOrderDetailComponent implements OnInit {
  private readonly productionService = inject(ProductionService);
  private readonly inventoryService = inject(InventoryService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly messages = inject(MessageService);

  readonly BackIcon = ArrowLeft;
  readonly FactoryIcon = Factory;
  readonly ConfirmIcon = CircleCheck;
  readonly PlayIcon = Play;
  readonly CancelIcon = Ban;
  readonly AlertIcon = CircleAlert;
  readonly CheckIcon = Check;
  readonly XIcon = X;
  readonly HistoryIcon = History;

  readonly statusLabels = PRODUCTION_ORDER_STATUS_LABELS;
  readonly statusBadge = PRODUCTION_ORDER_STATUS_BADGE;
  readonly shortCode = shortOrderCode;

  readonly order = signal<ProductionOrderResponseDto | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly pendingAction = signal<OrderAction | null>(null);
  readonly stockByProduct = signal<Map<string, number> | null>(null);
  cancelReason = '';

  readonly isOpen = computed(() => {
    const status = this.order()?.status;
    return status === 'draft' || status === 'confirmed' || status === 'in_process';
  });

  readonly unitsToProduce = computed(() => {
    const o = this.order();
    return o ? round3(o.quantity * (o.recipe?.yieldQuantity || 0)) : 0;
  });

  readonly requirements = computed(() => {
    const o = this.order();
    if (!o?.recipe) return [];
    const stock = this.isOpen() ? this.stockByProduct() : null;
    return o.recipe.recipeItems.map(item => {
      const required = round3(item.quantity * o.quantity);
      const available = stock ? stock.get(item.ingredientId) ?? 0 : null;
      return {
        id: item.id,
        productId: item.ingredientId,
        name: item.ingredient?.name || 'Producto eliminado',
        sku: item.ingredient?.sku,
        unit: item.unit || item.ingredient?.unit || 'u.',
        perBatch: item.quantity,
        required,
        available,
        shortage: available === null ? 0 : Math.max(0, round3(required - available))
      };
    });
  });

  readonly shortages = computed(() => this.requirements().filter(r => r.shortage > 0));

  readonly steps = computed(() => {
    const o = this.order();
    if (!o) return [];
    const order: string[] = ['draft', 'confirmed', 'in_process', 'finished'];
    const currentIndex = order.indexOf(o.status);
    const cancelled = o.status === 'cancelled';
    const dates = [o.createdAt, o.confirmedAt, o.startedAt, o.finishedAt];
    const labels = ['Borrador', 'Confirmada', 'En proceso', 'Finalizada'];
    return labels.map((label, i) => {
      const reached = !!dates[i] || (!cancelled && i <= currentIndex);
      const state = cancelled
        ? reached ? 'done' : ''
        : i < currentIndex || (o.status === 'finished' && i === currentIndex) ? 'done' : i === currentIndex ? 'current' : '';
      return { label, date: dates[i], state };
    });
  });

  constructor() {
    const state = this.router.getCurrentNavigation()?.extras?.state as { flash?: string } | undefined;
    if (state?.flash) {
      queueMicrotask(() => this.messages.add({ severity: 'success', summary: 'Listo', detail: state.flash, life: 7000 }));
    }
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) return;
    this.loading.set(true);
    this.error.set(null);
    this.productionService.getOrderById(id).subscribe({
      next: order => {
        this.order.set(order);
        this.loading.set(false);
        this.loadStock();
      },
      error: err => {
        this.error.set(apiErrorMessage(err, 'No se pudo cargar la orden de producción.'));
        this.loading.set(false);
      }
    });
  }

  private loadStock(): void {
    const o = this.order();
    if (!o || !this.isOpen()) return;
    this.inventoryService.getWarehouseStock(o.warehouseId).subscribe({
      next: stocks => {
        const map = new Map<string, number>();
        (stocks || []).forEach(s => map.set(s.productId, (Number(s.quantity) || 0) - (Number(s.reservedQuantity) || 0)));
        this.stockByProduct.set(map);
      },
      error: () => this.stockByProduct.set(null)
    });
  }

  back(): void {
    this.router.navigate(['/production/orders']);
  }

  can(action: OrderAction): boolean {
    const o = this.order();
    return !!o && canPerformAction(o.status, action);
  }

  ask(action: OrderAction): void {
    this.cancelReason = '';
    this.pendingAction.set(action);
  }

  closeDialog(): void {
    if (!this.busy()) this.pendingAction.set(null);
  }

  runAction(): void {
    const o = this.order();
    const action = this.pendingAction();
    if (!o || !action) return;

    const requests: Record<OrderAction, () => Observable<ProductionOrderResponseDto>> = {
      confirm: () => this.productionService.confirmOrder(o.id),
      start: () => this.productionService.startOrder(o.id),
      execute: () => this.productionService.executeOrder(o.id),
      cancel: () => this.productionService.cancelOrder(o.id, { reason: this.cancelReason.trim() || undefined })
    };
    const success: Record<OrderAction, string> = {
      confirm: 'Orden confirmada: hay stock suficiente de los insumos.',
      start: 'Producción iniciada.',
      execute: 'Producción ejecutada: los insumos se descontaron y el producto ingresó al inventario.',
      cancel: 'Orden cancelada.'
    };

    this.busy.set(true);
    requests[action]().subscribe({
      next: updated => {
        this.order.set(updated);
        this.busy.set(false);
        this.pendingAction.set(null);
        this.messages.add({ severity: 'success', summary: 'Listo', detail: success[action], life: 6000 });
        this.loadStock();
      },
      error: err => {
        this.busy.set(false);
        this.pendingAction.set(null);
        this.messages.add({ severity: 'error', summary: 'No se pudo completar', detail: apiErrorMessage(err, 'Inténtalo nuevamente.'), life: 9000 });
        this.loadStock();
      }
    });
  }

  goToKardex(productId: string): void {
    this.router.navigate(['/inventory/kardex'], { queryParams: { productId } });
  }

  formatCurrency(amount: number | null | undefined): string {
    if (amount === null || amount === undefined) return '—';
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(amount);
  }

  formatQty(value: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { maximumFractionDigits: 3 }).format(value || 0);
  }

  formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    const value = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00') : new Date(date);
    return value.toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  formatDateTime(date: Date | string | null | undefined): string {
    if (!date) return '';
    return new Date(date).toLocaleString('es-CL', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
}
