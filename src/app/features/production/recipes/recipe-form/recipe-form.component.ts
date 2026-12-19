// recipe-form.component.ts
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, Subject, concat, debounceTime, distinctUntilChanged, of, switchMap, toArray, catchError } from 'rxjs';
import { DropdownModule } from 'primeng/dropdown';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import {
  LucideAngularModule,
  ArrowLeft,
  ClipboardList,
  Plus,
  Trash2,
  Save,
  CircleAlert,
  Info,
  PackageSearch
} from 'lucide-angular';

import { ProductionService } from '../../../../services/production/production.service';
import { ProductsService } from '../../../../services/products/products.service';
import { Product } from '../../../../interfaces/product.interfaces';
import { RecipeResponseDto, RecipeItemResponseDto } from '../../../../interfaces/production.interfaces';
import { ButtonLibComponent } from '../../../../shared/components/buttonlib/button-lib.component';
import { apiErrorMessage } from '../../../../shared/utils/http-error.util';

interface ProductOption {
  value: string;
  label: string;
  sku?: string;
}

interface ItemFormValue {
  id: string | null;
  ingredientId: string | null;
  quantity: number | null;
  unit: string;
  notes: string;
}

/** Datos mínimos de producto para calcular costos (catálogo o relación de la receta) */
interface ProductInfo {
  id: string;
  name: string;
  sku?: string;
  unit?: string;
  price?: number;
  costPrice?: number;
  stock?: number;
  productType?: string;
}

@Component({
  selector: 'app-recipe-form',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    DropdownModule,
    InputNumberModule,
    InputTextModule,
    InputTextareaModule,
    ToastModule,
    TooltipModule,
    LucideAngularModule,
    ButtonLibComponent
  ],
  providers: [MessageService],
  templateUrl: './recipe-form.component.html',
  styleUrl: './recipe-form.component.scss'
})
export class RecipeFormComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly productionService = inject(ProductionService);
  private readonly productsService = inject(ProductsService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly messages = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  readonly BackIcon = ArrowLeft;
  readonly RecipeIcon = ClipboardList;
  readonly PlusIcon = Plus;
  readonly TrashIcon = Trash2;
  readonly SaveIcon = Save;
  readonly AlertIcon = CircleAlert;
  readonly InfoIcon = Info;
  readonly EmptyIcon = PackageSearch;

  readonly recipeId = signal<string | null>(null);
  readonly isEdit = computed(() => !!this.recipeId());
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly catalogLoading = signal(false);
  readonly submitted = signal(false);

  /** Productos conocidos (catálogo + relaciones de la receta), indexados por id */
  private readonly productIndex = signal<Map<string, ProductInfo>>(new Map());
  private originalItems: RecipeItemResponseDto[] = [];
  private readonly search$ = new Subject<string>();

  readonly form: FormGroup = this.fb.group({
    finishedProductId: [null as string | null, Validators.required],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    yieldQuantity: [1 as number | null, [Validators.required, Validators.min(0.001)]],
    productionTimeMinutes: [null as number | null, [Validators.min(1)]],
    description: [''],
    notes: [''],
    items: this.fb.array<FormGroup>([])
  });

  /** Valor del formulario como signal (para el resumen en vivo) */
  readonly value = signal(this.form.getRawValue());

  readonly productOptions = computed<ProductOption[]>(() =>
    [...this.productIndex().values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
      .map(p => ({ value: p.id, label: p.sku ? `${p.name} · ${p.sku}` : p.name, sku: p.sku }))
  );

  /** Los servicios no se fabrican: no se ofrecen como producto terminado */
  readonly finishedOptions = computed<ProductOption[]>(() =>
    this.productOptions().filter(o => this.productIndex().get(o.value)?.productType !== 'service')
  );

  readonly finishedProduct = computed(() => this.product(this.value().finishedProductId));

  readonly itemRows = computed(() =>
    ((this.value().items || []) as ItemFormValue[]).map(item => {
      const product = this.product(item.ingredientId);
      const quantity = Number(item.quantity) || 0;
      const unitCost = Number(product?.costPrice) || 0;
      return { product, quantity, unitCost, subtotal: unitCost * quantity };
    })
  );

  /** Las filas con problemas (repetidas o el propio producto) no suman al costo */
  readonly batchCost = computed(() => {
    const issues = this.rowIssues();
    return this.itemRows().reduce((sum, row, i) => (issues[i] ? sum : sum + row.subtotal), 0);
  });

  readonly unitCost = computed(() => {
    const yieldQuantity = Number(this.value().yieldQuantity) || 0;
    return yieldQuantity > 0 ? this.batchCost() / yieldQuantity : 0;
  });

  readonly salePrice = computed(() => Number(this.finishedProduct()?.price) || 0);

  readonly margin = computed(() => {
    const price = this.salePrice();
    if (!price || !this.itemRows().length) return null;
    return (price - this.unitCost()) / price;
  });

  readonly missingCostCount = computed(
    () => this.itemRows().filter(row => row.product && !(row.unitCost > 0)).length
  );

  readonly rowIssues = computed(() => {
    const value = this.value();
    const items = (value.items || []) as ItemFormValue[];
    const seen = new Map<string, number>();
    return items.map((item, index) => {
      if (!item.ingredientId) return null;
      if (item.ingredientId === value.finishedProductId) {
        return 'El producto terminado no puede ser su propio insumo';
      }
      const first = seen.get(item.ingredientId);
      if (first !== undefined) return `Repetido (ya está en la fila ${first + 1})`;
      seen.set(item.ingredientId, index);
      return null;
    });
  });

  readonly hasRowIssues = computed(() => this.rowIssues().some(Boolean));

  constructor() {
    // Mensaje enviado por la pantalla anterior (solo durante la navegación, no al recargar)
    const state = this.router.getCurrentNavigation()?.extras?.state as { flash?: string; flashSeverity?: string } | undefined;
    if (state?.flash) {
      const severity = state.flashSeverity || 'success';
      queueMicrotask(() =>
        this.messages.add({ severity, summary: severity === 'warn' ? 'Atención' : 'Listo', detail: state.flash, life: 8000 })
      );
    }
  }

  get items(): FormArray<FormGroup> {
    return this.form.get('items') as FormArray<FormGroup>;
  }

  ngOnInit(): void {
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.value.set(this.form.getRawValue());
        // El aviso de validación desaparece en cuanto el formulario queda correcto
        if (this.saveError() && !this.saving() && this.form.valid && !this.hasRowIssues()) {
          this.saveError.set(null);
        }
      });

    this.search$
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        switchMap(term => {
          this.catalogLoading.set(true);
          return this.productsService.getSalesCatalog(term, 50).pipe(catchError(() => of([] as Product[])));
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(products => {
        this.mergeProducts(products);
        this.catalogLoading.set(false);
      });

    this.loadCatalog();

    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.recipeId.set(id);
      this.loadRecipe(id);
    } else {
      this.addItem();
    }
  }

  // ===== Carga =====

  private loadCatalog(): void {
    this.catalogLoading.set(true);
    this.productsService.getSalesCatalog(undefined, 100).subscribe({
      next: products => {
        this.mergeProducts(products);
        this.catalogLoading.set(false);
      },
      error: err => {
        this.catalogLoading.set(false);
        this.messages.add({
          severity: 'error',
          summary: 'No se pudo cargar el catálogo',
          detail: apiErrorMessage(err, 'Escribe en el buscador para intentar nuevamente.')
        });
      }
    });
  }

  private loadRecipe(id: string): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.productionService.getRecipeById(id).subscribe({
      next: recipe => {
        this.applyRecipe(recipe);
        this.loading.set(false);
      },
      error: err => {
        this.loadError.set(apiErrorMessage(err, 'No se pudo cargar la receta.'));
        this.loading.set(false);
      }
    });
  }

  private applyRecipe(recipe: RecipeResponseDto): void {
    // Asegura que los productos de la receta estén en las opciones aunque no vengan en el catálogo
    const related: ProductInfo[] = [];
    if (recipe.finishedProduct) related.push({ ...recipe.finishedProduct });
    recipe.recipeItems.forEach(item => item.ingredient && related.push({ ...item.ingredient }));
    this.mergeProducts(related, false);

    this.originalItems = recipe.recipeItems;
    this.items.clear();
    recipe.recipeItems.forEach(item =>
      this.items.push(
        this.createItem({
          id: item.id,
          ingredientId: item.ingredientId,
          quantity: item.quantity,
          unit: item.unit || '',
          notes: item.notes || ''
        })
      )
    );

    this.form.patchValue({
      finishedProductId: recipe.finishedProductId,
      name: recipe.name,
      yieldQuantity: recipe.yieldQuantity,
      productionTimeMinutes: recipe.productionTimeMinutes,
      description: recipe.description || '',
      notes: recipe.notes || ''
    });
    // El producto terminado no se puede cambiar (las órdenes dependen de él)
    this.form.get('finishedProductId')?.disable();
    this.value.set(this.form.getRawValue());
  }

  private mergeProducts(products: ProductInfo[] | Product[], overwrite = true): void {
    this.productIndex.update(current => {
      const next = new Map(current);
      (products as ProductInfo[]).forEach(p => {
        if (!p?.id) return;
        if (!overwrite && next.has(p.id)) return;
        next.set(p.id, {
          id: p.id,
          name: p.name,
          sku: p.sku,
          unit: p.unit,
          price: p.price !== undefined && p.price !== null ? Number(p.price) : undefined,
          costPrice: p.costPrice !== undefined && p.costPrice !== null ? Number(p.costPrice) : undefined,
          stock: p.stock !== undefined && p.stock !== null ? Number(p.stock) : undefined,
          productType: p.productType
        });
      });
      return next;
    });
  }

  product(id: string | null | undefined): ProductInfo | undefined {
    return id ? this.productIndex().get(id) : undefined;
  }

  onSearch(term: string): void {
    const value = (term || '').trim();
    if (value.length >= 2) this.search$.next(value);
  }

  // ===== Insumos =====

  private createItem(value?: Partial<ItemFormValue>): FormGroup {
    return this.fb.group({
      id: [value?.id ?? null],
      ingredientId: [value?.ingredientId ?? null, Validators.required],
      quantity: [value?.quantity ?? 1, [Validators.required, Validators.min(0.001)]],
      unit: [value?.unit ?? ''],
      notes: [value?.notes ?? '']
    });
  }

  addItem(): void {
    this.items.push(this.createItem());
  }

  removeItem(index: number): void {
    this.items.removeAt(index);
  }

  onFinishedProductChange(productId: string): void {
    const product = this.product(productId);
    const nameControl = this.form.get('name');
    if (product && nameControl && !nameControl.value?.trim()) {
      nameControl.setValue(`Receta ${product.name}`);
    }
  }

  onIngredientChange(index: number, productId: string): void {
    const product = this.product(productId);
    const unitControl = this.items.at(index).get('unit');
    if (product?.unit && unitControl && !unitControl.value) {
      unitControl.setValue(product.unit);
    }
  }

  // ===== Validación =====

  invalid(path: string): boolean {
    const control = this.form.get(path);
    return !!control && control.invalid && (control.touched || this.submitted());
  }

  itemInvalid(index: number, field: string): boolean {
    const control = this.items.at(index)?.get(field);
    return !!control && control.invalid && (control.touched || this.submitted());
  }

  // ===== Guardar =====

  save(): void {
    this.submitted.set(true);
    this.saveError.set(null);

    if (this.form.invalid || this.hasRowIssues()) {
      this.form.markAllAsTouched();
      this.saveError.set(
        this.hasRowIssues()
          ? 'Revisa los insumos marcados en rojo antes de guardar.'
          : 'Completa los campos obligatorios marcados en rojo.'
      );
      return;
    }

    this.saving.set(true);
    const raw = this.form.getRawValue();
    const items = (raw.items as ItemFormValue[]).filter(item => item.ingredientId && Number(item.quantity) > 0);
    const time = raw.productionTimeMinutes ? Math.round(Number(raw.productionTimeMinutes)) : null;

    if (this.isEdit()) {
      this.update(this.recipeId()!, raw, items, time);
    } else {
      this.create(raw, items, time);
    }
  }

  private create(raw: any, items: ItemFormValue[], time: number | null): void {
    this.productionService
      .createRecipe({
        finishedProductId: raw.finishedProductId,
        name: raw.name.trim(),
        description: raw.description?.trim() || undefined,
        yieldQuantity: Number(raw.yieldQuantity),
        productionTimeMinutes: time ?? undefined,
        notes: raw.notes?.trim() || undefined
      })
      .subscribe({
        next: recipe => {
          const ops = items.map(item =>
            this.productionService.addRecipeItem(recipe.id, {
              ingredientId: item.ingredientId!,
              quantity: Number(item.quantity),
              unit: item.unit?.trim() || undefined,
              notes: item.notes?.trim() || undefined
            })
          );
          this.runSequential(ops).subscribe({
            next: () => this.finish(recipe.id, 'Receta creada correctamente.'),
            error: err => {
              // La receta quedó creada: se abre en modo edición para corregir el insumo con problema
              this.saving.set(false);
              this.router.navigate(['/production/recipes', recipe.id, 'edit'], {
                state: { flash: `La receta se creó, pero un insumo no se pudo agregar: ${apiErrorMessage(err, 'error desconocido')}`, flashSeverity: 'warn' }
              });
            }
          });
        },
        error: err => {
          this.saving.set(false);
          this.saveError.set(apiErrorMessage(err, 'No se pudo crear la receta.'));
        }
      });
  }

  private update(id: string, raw: any, items: ItemFormValue[], time: number | null): void {
    const keptIds = new Set(items.filter(i => i.id).map(i => i.id));
    const ops: Observable<unknown>[] = [
      this.productionService.updateRecipe(id, {
        name: raw.name.trim(),
        description: raw.description?.trim() || '',
        yieldQuantity: Number(raw.yieldQuantity),
        productionTimeMinutes: time,
        notes: raw.notes?.trim() || ''
      })
    ];

    // Insumos eliminados
    this.originalItems
      .filter(original => !keptIds.has(original.id))
      .forEach(original => ops.push(this.productionService.removeRecipeItem(id, original.id)));

    items.forEach(item => {
      const original = item.id ? this.originalItems.find(o => o.id === item.id) : undefined;
      if (original && original.ingredientId === item.ingredientId) {
        const changed =
          Number(original.quantity) !== Number(item.quantity) ||
          (original.unit || '') !== (item.unit?.trim() || '') ||
          (original.notes || '') !== (item.notes?.trim() || '');
        if (changed) {
          ops.push(
            this.productionService.updateRecipeItem(id, original.id, {
              quantity: Number(item.quantity),
              unit: item.unit?.trim() || '',
              notes: item.notes?.trim() || ''
            })
          );
        }
        return;
      }
      if (original) {
        // Se cambió el producto de una fila existente: se reemplaza el insumo
        ops.push(this.productionService.removeRecipeItem(id, original.id));
      }
      ops.push(
        this.productionService.addRecipeItem(id, {
          ingredientId: item.ingredientId!,
          quantity: Number(item.quantity),
          unit: item.unit?.trim() || undefined,
          notes: item.notes?.trim() || undefined
        })
      );
    });

    this.runSequential(ops).subscribe({
      next: () => this.finish(id, 'Cambios guardados.'),
      error: err => {
        this.saving.set(false);
        this.saveError.set(apiErrorMessage(err, 'No se pudieron guardar todos los cambios.'));
        // Recarga el estado real para que el formulario refleje lo que sí se guardó
        this.loadRecipe(id);
      }
    });
  }

  private runSequential(ops: Observable<unknown>[]): Observable<unknown[]> {
    return ops.length ? concat(...ops).pipe(toArray()) : of([]);
  }

  private finish(id: string, message: string): void {
    this.saving.set(false);
    this.router.navigate(['/production/recipes', id], { state: { flash: message } });
  }

  cancel(): void {
    const id = this.recipeId();
    this.router.navigate(id ? ['/production/recipes', id] : ['/production/recipes']);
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

}
