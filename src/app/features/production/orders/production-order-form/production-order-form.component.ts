// production-order-form.component.ts
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, of, catchError } from 'rxjs';
import { DropdownModule } from 'primeng/dropdown';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { TooltipModule } from 'primeng/tooltip';
import {
  LucideAngularModule,
  ArrowLeft,
  Factory,
  Save,
  CircleAlert,
  CircleCheck,
  TriangleAlert,
  ClipboardList,
  Warehouse as WarehouseIcon
} from 'lucide-angular';

import { ProductionService } from '../../../../services/production/production.service';
import { WarehousesService } from '../../../../services/inventory/warehouses.service';
import { InventoryService } from '../../../../services/inventory/inventory.service';
import { RecipeResponseDto } from '../../../../interfaces/production.interfaces';
import { Warehouse } from '../../../../interfaces/inventory.interfaces';
import { ButtonLibComponent } from '../../../../shared/components/buttonlib/button-lib.component';
import { apiErrorMessage } from '../../../../shared/utils/http-error.util';

export interface RequirementRow {
  ingredientId: string;
  name: string;
  sku?: string;
  unit: string;
  perBatch: number;
  required: number;
  available: number | null;
  shortage: number;
  wholeNumber: boolean;
  unitCost: number;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

@Component({
  selector: 'app-production-order-form',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    DropdownModule,
    InputNumberModule,
    InputTextModule,
    InputTextareaModule,
    TooltipModule,
    LucideAngularModule,
    ButtonLibComponent
  ],
  templateUrl: './production-order-form.component.html',
  styleUrl: './production-order-form.component.scss'
})
export class ProductionOrderFormComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly productionService = inject(ProductionService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly inventoryService = inject(InventoryService);
  readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly BackIcon = ArrowLeft;
  readonly FactoryIcon = Factory;
  readonly SaveIcon = Save;
  readonly AlertIcon = CircleAlert;
  readonly OkIcon = CircleCheck;
  readonly WarnIcon = TriangleAlert;
  readonly RecipeIcon = ClipboardList;
  readonly WarehouseIcon = WarehouseIcon;

  readonly recipes = signal<RecipeResponseDto[]>([]);
  readonly warehouses = signal<Warehouse[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly submitted = signal(false);
  readonly stockLoading = signal(false);
  /** productId → cantidad disponible en la bodega seleccionada */
  readonly stockByProduct = signal<Map<string, number> | null>(null);

  readonly today = new Date().toISOString().slice(0, 10);

  readonly form = this.fb.group({
    recipeId: [null as string | null, Validators.required],
    warehouseId: [null as string | null, Validators.required],
    quantity: [1 as number | null, [Validators.required, Validators.min(1)]],
    scheduledDate: [''],
    notes: ['']
  });

  readonly value = signal(this.form.getRawValue());

  readonly recipeOptions = computed(() =>
    this.recipes().map(r => ({
      value: r.id,
      label: r.name,
      product: r.finishedProduct?.name || '',
      items: r.recipeItems.length,
      disabled: r.recipeItems.length === 0
    }))
  );

  readonly warehouseOptions = computed(() =>
    this.warehouses().map(w => ({ value: w.id, label: `${w.name} (${w.code})`, isDefault: w.isDefault }))
  );

  readonly recipe = computed(() => this.recipes().find(r => r.id === this.value().recipeId) || null);
  readonly lots = computed(() => Number(this.value().quantity) || 0);
  readonly unitsToProduce = computed(() => round3(this.lots() * (this.recipe()?.yieldQuantity || 0)));

  readonly requirements = computed<RequirementRow[]>(() => {
    const recipe = this.recipe();
    if (!recipe) return [];
    const stock = this.stockByProduct();
    const lots = this.lots();
    return recipe.recipeItems.map(item => {
      const required = round3(item.quantity * lots);
      const available = stock ? stock.get(item.ingredientId) ?? 0 : null;
      return {
        ingredientId: item.ingredientId,
        name: item.ingredient?.name || 'Producto eliminado',
        sku: item.ingredient?.sku,
        unit: item.unit || item.ingredient?.unit || 'u.',
        perBatch: item.quantity,
        required,
        available,
        shortage: available === null ? 0 : Math.max(0, round3(required - available)),
        wholeNumber: Number.isInteger(required),
        unitCost: Number(item.ingredient?.costPrice) || 0
      };
    });
  });

  readonly shortages = computed(() => this.requirements().filter(r => r.shortage > 0));
  readonly fractional = computed(() => this.requirements().filter(r => !r.wholeNumber));
  readonly fractionalOutput = computed(() => this.lots() > 0 && !Number.isInteger(this.unitsToProduce()));
  readonly estimatedCost = computed(() => this.requirements().reduce((sum, r) => sum + r.unitCost * r.required, 0));
  readonly blockingIssue = computed(() => this.fractional().length > 0 || this.fractionalOutput());

  ngOnInit(): void {
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.value.set(this.form.getRawValue()));

    this.form.get('warehouseId')!.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(id => this.loadStock(id));

    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    forkJoin({
      recipes: this.productionService.getActiveRecipes(),
      warehouses: this.warehousesService.getActive().pipe(catchError(() => of([] as Warehouse[])))
    }).subscribe({
      next: ({ recipes, warehouses }) => {
        this.recipes.set(recipes);
        this.warehouses.set(warehouses);

        const preselected = this.route.snapshot.queryParamMap.get('recipeId');
        const recipe = recipes.find(r => r.id === preselected && r.recipeItems.length > 0);
        const warehouse = warehouses.find(w => w.isDefault) || warehouses[0];
        this.form.patchValue({ recipeId: recipe?.id ?? null, warehouseId: warehouse?.id ?? null });
        this.loading.set(false);
      },
      error: err => {
        this.loadError.set(apiErrorMessage(err, 'No se pudieron cargar las recetas activas.'));
        this.loading.set(false);
      }
    });
  }

  private loadStock(warehouseId: string | null): void {
    if (!warehouseId) {
      this.stockByProduct.set(null);
      return;
    }
    this.stockLoading.set(true);
    this.inventoryService.getWarehouseStock(warehouseId).subscribe({
      next: stocks => {
        const map = new Map<string, number>();
        (stocks || []).forEach(s => map.set(s.productId, (Number(s.quantity) || 0) - (Number(s.reservedQuantity) || 0)));
        this.stockByProduct.set(map);
        this.stockLoading.set(false);
      },
      error: () => {
        this.stockByProduct.set(null);
        this.stockLoading.set(false);
      }
    });
  }

  invalid(path: string): boolean {
    const control = this.form.get(path);
    return !!control && control.invalid && (control.touched || this.submitted());
  }

  save(): void {
    this.submitted.set(true);
    this.saveError.set(null);

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.saveError.set('Completa los campos obligatorios marcados en rojo.');
      return;
    }
    if (this.blockingIssue()) {
      this.saveError.set('Las cantidades deben dar números enteros: ajusta la cantidad de lotes o la receta.');
      return;
    }

    const raw = this.form.getRawValue();
    this.saving.set(true);
    this.productionService
      .createOrder({
        recipeId: raw.recipeId!,
        warehouseId: raw.warehouseId!,
        quantity: Number(raw.quantity),
        scheduledDate: raw.scheduledDate || undefined,
        notes: raw.notes?.trim() || undefined
      })
      .subscribe({
        next: order => {
          this.saving.set(false);
          this.router.navigate(['/production/orders', order.id], {
            state: {
              flash: this.shortages().length
                ? 'Orden creada en borrador. Repón el stock faltante antes de confirmarla.'
                : 'Orden creada en borrador. Confírmala para reservar el plan de producción.'
            }
          });
        },
        error: err => {
          this.saving.set(false);
          this.saveError.set(apiErrorMessage(err, 'No se pudo crear la orden de producción.'));
        }
      });
  }

  cancel(): void {
    this.router.navigate(['/production/orders']);
  }

  formatCurrency(amount: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(amount || 0);
  }

  formatQty(value: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { maximumFractionDigits: 3 }).format(value || 0);
  }
}
