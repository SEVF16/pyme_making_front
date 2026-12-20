// recipes.component.ts
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import {
  LucideAngularModule,
  ClipboardList,
  Plus,
  Search,
  Eye,
  Power,
  PowerOff,
  RefreshCw,
  CircleAlert,
  CircleCheck,
  TriangleAlert,
  Factory
} from 'lucide-angular';

import { ProductionService } from '../../../services/production/production.service';
import {
  RecipeResponseDto,
  recipeBatchCost,
  recipeUnitCost,
  itemsWithoutCost
} from '../../../interfaces/production.interfaces';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { RecipeFormComponent } from './recipe-form/recipe-form.component';

type StatusFilter = 'all' | 'active' | 'inactive';

@Component({
  selector: 'app-recipes',
  standalone: true,
  imports: [
    SidebarViewComponent,
    RecipeFormComponent,CommonModule, FormsModule, ToastModule, TooltipModule, LucideAngularModule, ButtonLibComponent],
  providers: [MessageService],
  templateUrl: './recipes.component.html',
  styleUrl: './recipes.component.scss'
})
export class RecipesComponent implements OnInit {
  private readonly productionService = inject(ProductionService);
  private readonly router = inject(Router);
  private readonly sidebarRoute = inject(ActivatedRoute);
  private readonly messages = inject(MessageService);

  readonly RecipeIcon = ClipboardList;
  readonly PlusIcon = Plus;
  readonly SearchIcon = Search;
  readonly EyeIcon = Eye;
  readonly PowerIcon = Power;
  readonly PowerOffIcon = PowerOff;
  readonly RefreshIcon = RefreshCw;
  readonly AlertIcon = CircleAlert;
  readonly CheckIcon = CircleCheck;
  readonly WarnIcon = TriangleAlert;
  readonly FactoryIcon = Factory;

  readonly recipes = signal<RecipeResponseDto[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly status = signal<StatusFilter>('all');
  readonly busyId = signal<string | null>(null);
  readonly confirmTarget = signal<RecipeResponseDto | null>(null);

  readonly statusFilters: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: 'Todas' },
    { value: 'active', label: 'Activas' },
    { value: 'inactive', label: 'Inactivas' }
  ];

  readonly stats = computed(() => {
    const list = this.recipes();
    return {
      total: list.length,
      active: list.filter(r => r.isActive).length,
      inactive: list.filter(r => !r.isActive).length,
      withoutItems: list.filter(r => (r.recipeItems?.length ?? 0) === 0).length
    };
  });

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.status();
    return this.recipes().filter(r => {
      if (status === 'active' && !r.isActive) return false;
      if (status === 'inactive' && r.isActive) return false;
      if (!term) return true;
      return [r.name, r.description, r.finishedProduct?.name, r.finishedProduct?.sku]
        .some(value => (value || '').toLowerCase().includes(term));
    });
  });

  ngOnInit(): void {
    // Accesos directos: ?new=1 abre el formulario de creación
    if (this.sidebarRoute.snapshot.queryParamMap.get('new') === '1') {
      setTimeout(() => this.create());
      this.router.navigate([], { relativeTo: this.sidebarRoute, queryParams: {}, replaceUrl: true });
    }

    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.productionService.getRecipes().subscribe({
      next: recipes => {
        this.recipes.set(recipes);
        this.loading.set(false);
      },
      error: err => {
        this.error.set(apiErrorMessage(err, 'No se pudieron cargar las recetas.'));
        this.loading.set(false);
      }
    });
  }

  // ===== Navegación =====

  /** Panel lateral de creación */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  create(): void {
    this.formSidebar.visible = true;
  }

  closeForm(): void {
    this.formSidebar.visible = false;
  }

  /** Registro creado: se abre su ficha */
  onFormSaved(id: string): void {
    this.closeForm();
    this.router.navigate(['/production/recipes', id]);
  }

  view(recipe: RecipeResponseDto): void {
    this.router.navigate(['/production/recipes', recipe.id]);
  }

  newOrder(recipe: RecipeResponseDto, event?: Event): void {
    event?.stopPropagation();
    this.router.navigate(['/production/orders'], { queryParams: { new: '1', recipeId: recipe.id } });
  }

  // ===== Activar / desactivar =====

  toggle(recipe: RecipeResponseDto, event?: Event): void {
    event?.stopPropagation();
    if (recipe.isActive) {
      this.confirmTarget.set(recipe);
      return;
    }
    this.setActive(recipe, true);
  }

  cancelConfirm(): void {
    if (!this.busyId()) this.confirmTarget.set(null);
  }

  runConfirm(): void {
    const recipe = this.confirmTarget();
    if (recipe) this.setActive(recipe, false);
  }

  private setActive(recipe: RecipeResponseDto, active: boolean): void {
    this.busyId.set(recipe.id);
    const request = active
      ? this.productionService.activateRecipe(recipe.id)
      : this.productionService.deactivateRecipe(recipe.id);

    request.subscribe({
      next: updated => {
        this.recipes.update(list => list.map(r => (r.id === updated.id ? updated : r)));
        this.busyId.set(null);
        this.confirmTarget.set(null);
        this.messages.add({
          severity: 'success',
          summary: active ? 'Receta activada' : 'Receta desactivada',
          detail: active
            ? `«${recipe.name}» ya se puede usar en órdenes de producción.`
            : `«${recipe.name}» no estará disponible para nuevas órdenes.`
        });
      },
      error: err => {
        this.busyId.set(null);
        this.confirmTarget.set(null);
        this.messages.add({ severity: 'error', summary: 'No se pudo actualizar', detail: apiErrorMessage(err, 'Inténtalo nuevamente.') });
      }
    });
  }

  // ===== Formato =====

  batchCost(recipe: RecipeResponseDto): number {
    return recipeBatchCost(recipe);
  }

  unitCost(recipe: RecipeResponseDto): number {
    return recipeUnitCost(recipe);
  }

  missingCosts(recipe: RecipeResponseDto): number {
    return itemsWithoutCost(recipe);
  }

  formatCurrency(amount: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(amount || 0);
  }

  formatQty(value: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { maximumFractionDigits: 3 }).format(value || 0);
  }

  formatMinutes(minutes: number | null | undefined): string {
    if (!minutes) return '—';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
  }
}
