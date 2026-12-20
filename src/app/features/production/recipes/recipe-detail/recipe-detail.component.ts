// recipe-detail.component.ts
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import {
  LucideAngularModule,
  ArrowLeft,
  ClipboardList,
  Pencil,
  Power,
  PowerOff,
  Factory,
  CircleAlert,
  PackageSearch,
  History
} from 'lucide-angular';

import { ProductionService } from '../../../../services/production/production.service';
import {
  RecipeResponseDto,
  ProductionOrderResponseDto,
  PRODUCTION_ORDER_STATUS_LABELS,
  PRODUCTION_ORDER_STATUS_BADGE,
  recipeBatchCost,
  recipeUnitCost,
  itemsWithoutCost,
  shortOrderCode
} from '../../../../interfaces/production.interfaces';
import { ButtonLibComponent } from '../../../../shared/components/buttonlib/button-lib.component';
import { apiErrorMessage } from '../../../../shared/utils/http-error.util';
import { SidebarViewComponent } from '../../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { RecipeFormComponent } from '../recipe-form/recipe-form.component';

@Component({
  selector: 'app-recipe-detail',
  standalone: true,
  imports: [
    SidebarViewComponent,
    RecipeFormComponent,CommonModule, RouterLink, ToastModule, TooltipModule, LucideAngularModule, ButtonLibComponent],
  providers: [MessageService],
  templateUrl: './recipe-detail.component.html',
  styleUrl: './recipe-detail.component.scss'
})
export class RecipeDetailComponent implements OnInit {
  private readonly productionService = inject(ProductionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly messages = inject(MessageService);

  readonly BackIcon = ArrowLeft;
  readonly RecipeIcon = ClipboardList;
  readonly EditIcon = Pencil;
  readonly PowerIcon = Power;
  readonly PowerOffIcon = PowerOff;
  readonly FactoryIcon = Factory;
  readonly AlertIcon = CircleAlert;
  readonly EmptyIcon = PackageSearch;
  readonly HistoryIcon = History;

  readonly statusLabels = PRODUCTION_ORDER_STATUS_LABELS;
  readonly statusBadge = PRODUCTION_ORDER_STATUS_BADGE;
  readonly shortCode = shortOrderCode;

  readonly recipe = signal<RecipeResponseDto | null>(null);
  readonly orders = signal<ProductionOrderResponseDto[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly confirmDeactivate = signal(false);

  readonly batchCost = computed(() => (this.recipe() ? recipeBatchCost(this.recipe()!) : 0));
  readonly unitCost = computed(() => (this.recipe() ? recipeUnitCost(this.recipe()!) : 0));
  readonly missingCosts = computed(() => (this.recipe() ? itemsWithoutCost(this.recipe()!) : 0));
  readonly salePrice = computed(() => Number(this.recipe()?.finishedProduct?.price) || 0);
  readonly margin = computed(() => {
    const price = this.salePrice();
    if (!price || !this.recipe()?.recipeItems.length) return null;
    return (price - this.unitCost()) / price;
  });
  readonly canProduce = computed(() => !!this.recipe()?.isActive && (this.recipe()?.recipeItems.length ?? 0) > 0);

  constructor() {
    const state = this.router.getCurrentNavigation()?.extras?.state as { flash?: string } | undefined;
    if (state?.flash) {
      queueMicrotask(() => this.messages.add({ severity: 'success', summary: 'Listo', detail: state.flash }));
    }
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) this.load(id);
  }

  load(id = this.route.snapshot.paramMap.get('id')!): void {
    this.loading.set(true);
    this.error.set(null);
    this.productionService.getRecipeById(id).subscribe({
      next: recipe => {
        this.recipe.set(recipe);
        this.loading.set(false);
      },
      error: err => {
        this.error.set(apiErrorMessage(err, 'No se pudo cargar la receta.'));
        this.loading.set(false);
      }
    });

    this.productionService.getOrders().subscribe({
      next: orders => this.orders.set(orders.filter(o => o.recipeId === id).slice(0, 5)),
      error: () => this.orders.set([])
    });
  }

  back(): void {
    this.router.navigate(['/production/recipes']);
  }

  /** Panel lateral de edición */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  edit(): void {
    if (this.recipe()) {
      this.formSidebar.visible = true;
    }
  }

  closeForm(): void {
    this.formSidebar.visible = false;
  }

  onFormSaved(id: string): void {
    this.closeForm();
    this.load(id);
  }

  newOrder(): void {
    this.router.navigate(['/production/orders'], { queryParams: { new: '1', recipeId: this.recipe()!.id } });
  }

  openOrder(order: ProductionOrderResponseDto): void {
    this.router.navigate(['/production/orders', order.id]);
  }

  toggleActive(): void {
    const recipe = this.recipe();
    if (!recipe) return;
    if (recipe.isActive) {
      this.confirmDeactivate.set(true);
      return;
    }
    this.setActive(true);
  }

  setActive(active: boolean): void {
    const recipe = this.recipe();
    if (!recipe) return;
    this.busy.set(true);
    const request = active
      ? this.productionService.activateRecipe(recipe.id)
      : this.productionService.deactivateRecipe(recipe.id);
    request.subscribe({
      next: updated => {
        this.recipe.set(updated);
        this.busy.set(false);
        this.confirmDeactivate.set(false);
        this.messages.add({
          severity: 'success',
          summary: active ? 'Receta activada' : 'Receta desactivada',
          detail: active ? 'Ya puedes usarla en órdenes de producción.' : 'No estará disponible para nuevas órdenes.'
        });
      },
      error: err => {
        this.busy.set(false);
        this.confirmDeactivate.set(false);
        this.messages.add({ severity: 'error', summary: 'No se pudo actualizar', detail: apiErrorMessage(err, 'Inténtalo nuevamente.') });
      }
    });
  }

  cancelConfirm(): void {
    if (!this.busy()) this.confirmDeactivate.set(false);
  }

  // ===== Formato =====

  formatCurrency(amount: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(amount || 0);
  }

  formatPercent(value: number | null): string {
    return value === null ? '—' : new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 1 }).format(value);
  }

  formatQty(value: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { maximumFractionDigits: 3 }).format(value || 0);
  }

  formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    return new Date(date).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  formatMinutes(minutes: number | null | undefined): string {
    if (!minutes) return 'No definido';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
  }

  itemCost(costPrice: number | undefined, quantity: number): number {
    return (Number(costPrice) || 0) * (Number(quantity) || 0);
  }
}
