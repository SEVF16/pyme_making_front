// production-orders.component.ts
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable } from 'rxjs';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { MessageService } from 'primeng/api';
import {
  LucideAngularModule,
  Factory,
  Plus,
  Search,
  Eye,
  RefreshCw,
  CircleAlert,
  CircleCheck,
  Play,
  Ban
} from 'lucide-angular';

import { ProductionService } from '../../../services/production/production.service';
import {
  ProductionOrderResponseDto,
  ProductionOrderStatus,
  PRODUCTION_ORDER_STATUS_LABELS,
  PRODUCTION_ORDER_STATUS_BADGE,
  canPerformAction,
  shortOrderCode
} from '../../../interfaces/production.interfaces';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { ProductionOrderFormComponent } from './production-order-form/production-order-form.component';

type StatusFilter = 'all' | 'pending' | 'finished' | 'cancelled';
export type OrderAction = 'confirm' | 'start' | 'execute' | 'cancel';

const PENDING: ProductionOrderStatus[] = ['draft', 'confirmed', 'in_process'];

@Component({
  selector: 'app-production-orders',
  standalone: true,
  imports: [
    SidebarViewComponent,
    ProductionOrderFormComponent,CommonModule, FormsModule, ToastModule, TooltipModule, InputTextareaModule, LucideAngularModule, ButtonLibComponent],
  providers: [MessageService],
  templateUrl: './production-orders.component.html',
  styleUrl: './production-orders.component.scss'
})
export class ProductionOrdersComponent implements OnInit {
  private readonly productionService = inject(ProductionService);
  private readonly router = inject(Router);
  private readonly sidebarRoute = inject(ActivatedRoute);
  private readonly messages = inject(MessageService);

  readonly FactoryIcon = Factory;
  readonly PlusIcon = Plus;
  readonly SearchIcon = Search;
  readonly EyeIcon = Eye;
  readonly RefreshIcon = RefreshCw;
  readonly AlertIcon = CircleAlert;
  readonly ConfirmIcon = CircleCheck;
  readonly PlayIcon = Play;
  readonly CancelIcon = Ban;

  readonly statusLabels = PRODUCTION_ORDER_STATUS_LABELS;
  readonly statusBadge = PRODUCTION_ORDER_STATUS_BADGE;
  readonly shortCode = shortOrderCode;

  readonly orders = signal<ProductionOrderResponseDto[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly status = signal<StatusFilter>('all');
  readonly busyId = signal<string | null>(null);
  readonly pendingAction = signal<{ action: OrderAction; order: ProductionOrderResponseDto } | null>(null);
  cancelReason = '';

  readonly statusFilters: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: 'Todas' },
    { value: 'pending', label: 'Pendientes' },
    { value: 'finished', label: 'Finalizadas' },
    { value: 'cancelled', label: 'Canceladas' }
  ];

  readonly stats = computed(() => {
    const list = this.orders();
    const finished = list.filter(o => o.status === 'finished');
    return {
      draft: list.filter(o => o.status === 'draft').length,
      ready: list.filter(o => o.status === 'confirmed' || o.status === 'in_process').length,
      finished: finished.length,
      producedCost: finished.reduce((sum, o) => sum + (o.actualCost || 0), 0)
    };
  });

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.status();
    return this.orders().filter(o => {
      if (status === 'pending' && !PENDING.includes(o.status)) return false;
      if (status === 'finished' && o.status !== 'finished') return false;
      if (status === 'cancelled' && o.status !== 'cancelled') return false;
      if (!term) return true;
      return [shortOrderCode(o.id), o.recipe?.name, o.product?.name, o.product?.sku, o.warehouse?.name]
        .some(value => (value || '').toLowerCase().includes(term));
    });
  });

  ngOnInit(): void {
    // Accesos directos: ?new=1 abre el formulario de creación
    if (this.sidebarRoute.snapshot.queryParamMap.get('new') === '1') {
      this.presetRecipeId = this.sidebarRoute.snapshot.queryParamMap.get('recipeId');
      setTimeout(() => this.create());
      this.router.navigate([], { relativeTo: this.sidebarRoute, queryParams: {}, replaceUrl: true });
    }

    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.productionService.getOrders().subscribe({
      next: orders => {
        this.orders.set(orders);
        this.loading.set(false);
      },
      error: err => {
        this.error.set(apiErrorMessage(err, 'No se pudieron cargar las órdenes de producción.'));
        this.loading.set(false);
      }
    });
  }

  /** Receta preseleccionada al crear desde una receta (?recipeId=) */
  presetRecipeId: string | null = null;

  /** Panel lateral de creación */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  create(): void {
    this.formSidebar.visible = true;
  }

  closeForm(): void {
    this.formSidebar.visible = false;
    this.presetRecipeId = null;
  }

  /** Registro creado: se abre su ficha */
  onFormSaved(id: string): void {
    this.closeForm();
    this.router.navigate(['/production/orders', id]);
  }

  view(order: ProductionOrderResponseDto): void {
    this.router.navigate(['/production/orders', order.id]);
  }

  can(order: ProductionOrderResponseDto, action: OrderAction): boolean {
    return canPerformAction(order.status, action);
  }

  /** Siguiente paso sugerido para la orden (botón principal de la fila) */
  nextAction(order: ProductionOrderResponseDto): OrderAction | null {
    if (order.status === 'draft') return 'confirm';
    if (order.status === 'confirmed' || order.status === 'in_process') return 'execute';
    return null;
  }

  ask(action: OrderAction, order: ProductionOrderResponseDto, event?: Event): void {
    event?.stopPropagation();
    this.cancelReason = '';
    this.pendingAction.set({ action, order });
  }

  closeDialog(): void {
    if (!this.busyId()) this.pendingAction.set(null);
  }

  runAction(): void {
    const pending = this.pendingAction();
    if (!pending) return;
    const { action, order } = pending;

    const requests: Record<OrderAction, () => Observable<ProductionOrderResponseDto>> = {
      confirm: () => this.productionService.confirmOrder(order.id),
      start: () => this.productionService.startOrder(order.id),
      execute: () => this.productionService.executeOrder(order.id),
      cancel: () => this.productionService.cancelOrder(order.id, { reason: this.cancelReason.trim() || undefined })
    };
    const success: Record<OrderAction, string> = {
      confirm: 'Orden confirmada: hay stock suficiente de los insumos.',
      start: 'Producción iniciada.',
      execute: 'Producción ejecutada: los insumos se descontaron y el producto ingresó al inventario.',
      cancel: 'Orden cancelada.'
    };

    this.busyId.set(order.id);
    requests[action]().subscribe({
      next: updated => {
        this.orders.update(list => list.map(o => (o.id === updated.id ? { ...o, ...updated } : o)));
        this.busyId.set(null);
        this.pendingAction.set(null);
        this.messages.add({ severity: 'success', summary: 'Listo', detail: success[action], life: 6000 });
      },
      error: err => {
        this.busyId.set(null);
        this.pendingAction.set(null);
        this.messages.add({ severity: 'error', summary: 'No se pudo completar', detail: apiErrorMessage(err, 'Inténtalo nuevamente.'), life: 9000 });
      }
    });
  }

  units(order: ProductionOrderResponseDto): number | null {
    const yieldQuantity = Number(order.recipe?.yieldQuantity) || 0;
    return yieldQuantity ? order.quantity * yieldQuantity : null;
  }

  formatCurrency(amount: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(amount || 0);
  }

  formatQty(value: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { maximumFractionDigits: 3 }).format(value || 0);
  }

  formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    // Las fechas "YYYY-MM-DD" se interpretan como fecha local (evita el corrimiento por UTC)
    const value = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00') : new Date(date);
    return value.toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });
  }
}
