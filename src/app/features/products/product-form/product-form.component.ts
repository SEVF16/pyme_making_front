import { Component, inject, input, OnChanges, OnInit, output, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, Validators } from '@angular/forms';
import { InputComponent } from '../../../shared/components/input/input.component';
import { Option, SelectLibComponent } from '../../../shared/components/select-lib/select-lib.component';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { ToastModule } from 'primeng/toast';
import { FileUploadModule } from 'primeng/fileupload';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputSwitchModule } from 'primeng/inputswitch';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import { LucideAngularModule, Plus, Trash2, Wand2, Layers } from 'lucide-angular';
import {
  CreateProductDto,
  Product,
  ProductChangeEvent,
  ProductCategoryOption,
  ProductType,
  ProductVariantInput,
  ProductVariantOption,
} from '../../../interfaces/product.interfaces';
import { ProductsService } from '../../../services/products/products.service';
import { debounceTime } from 'rxjs';

/** Atributo en edición: los valores se escriben separados por coma */
interface VariantOptionRow {
  name: string;
  valuesText: string;
}

/** Fila de la grilla de variantes */
interface VariantRow {
  id?: string;
  attributes: Record<string, string>;
  sku: string;
  price: number | null;
  costPrice: number | null;
  stock: number | null;
  barcode: string;
}

const MAX_COMBINATIONS = 500;

@Component({
  selector: 'app-product-form',
  standalone: true,
  imports: [
    InputComponent, SelectLibComponent, FileUploadModule, ToastModule, CommonModule, FormsModule,
    InputTextModule, InputNumberModule, InputSwitchModule, TooltipModule, LucideAngularModule,
  ],
  providers: [MessageService],
  templateUrl: './product-form.component.html',
  styleUrl: './product-form.component.scss'
})
export class ProductFormComponent implements OnInit, OnChanges {
  private fb = inject(FormBuilder);
  private platformId = inject(PLATFORM_ID);
  private productsService = inject(ProductsService);

  readonly PlusIcon = Plus;
  readonly TrashIcon = Trash2;
  readonly GenerateIcon = Wand2;
  readonly VariantsIcon = Layers;

  product = input<Product | null>(null);
  /** Alias usado por la página de detalle de producto */
  productData = input<Product | CreateProductDto | null>(null);

  productForm!: FormGroup;
  /** Categorías de la lista global (más las propias de la empresa) */
  private loadedCategories: ProductCategoryOption[] = [];
  /** Categoría del producto cuando ya no está en la lista (producto anterior a la lista global) */
  private legacyCategory: string | null = null;
  categoryOptions: Option[] = [];

  readonly typeOptions: Option[] = [
    { label: 'Producto físico', value: 'physical' },
    { label: 'Servicio', value: 'service' },
    { label: 'Producto digital', value: 'digital' },
  ];
  uploadedFiles: any[] = [];
  productChange = output<ProductChangeEvent>();

  // ===== Variantes =====
  hasVariants = false;
  /** El producto ya es padre: no se puede volver a producto simple desde aquí */
  variantsLocked = false;
  /** El producto es una variante de otro: no puede tener variantes propias */
  isVariant = false;
  variantOptionRows: VariantOptionRow[] = [];
  variantRows: VariantRow[] = [];
  loadingVariants = false;
  variantsError: string | null = null;

  constructor(private messageService: MessageService) {}

  ngOnInit(): void {
    this.initializeForm();
    this.setupFormListener();
    this.applyProduct(this.currentProduct());
    this.loadCategories();
  }

  /** Solo los productos físicos llevan stock: servicios y productos digitales no */
  get isPhysical(): boolean {
    const type = this.productForm?.get('productType')?.value as ProductType | undefined;
    return type !== 'service' && type !== 'digital';
  }

  private loadCategories(): void {
    this.productsService.getCategories().subscribe({
      next: categories => {
        this.loadedCategories = categories;
        this.rebuildCategoryOptions();
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: 'Categorías',
          detail: 'No se pudo cargar la lista de categorías. Cierra el formulario e inténtalo de nuevo.',
        });
      },
    });
  }

  /**
   * Opciones del selector: la lista global y, si el producto tiene una categoría que ya no existe
   * en ella, esa categoría marcada como anterior para no perderla al editar.
   */
  private rebuildCategoryOptions(): void {
    const options: Option[] = this.loadedCategories.map(c => ({ label: c.name, value: c.name }));
    const legacy = this.legacyCategory;
    if (legacy && !options.some(o => this.sameCategory(o.value, legacy))) {
      options.push({ label: `${legacy} (anterior)`, value: legacy });
    }
    this.categoryOptions = options;
  }

  private sameCategory(a: string, b: string): boolean {
    const key = (v: string) => (v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    return key(a) === key(b);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['product'] || changes['productData']) && this.productForm) {
      this.applyProduct(this.currentProduct());
    }
  }

  private currentProduct(): Product | null {
    return this.product() ?? (this.productData() as Product | null);
  }

  private applyProduct(product: Product | null): void {
    this.resetVariants();

    if (!product) {
      this.productForm.reset({
        productType: 'physical',
        isActive: true,
        companyId: this.getStoredTenantId(),
      });
      this.legacyCategory = null;
      this.rebuildCategoryOptions();
      this.syncStockControl();
      return;
    }

    this.legacyCategory = product.category || null;
    this.rebuildCategoryOptions();

    this.productForm.patchValue({
      sku: product.sku,
      name: product.name,
      description: product.description,
      // La API devuelve los decimales como string ("49990.00")
      price: this.toNumber(product.price) ?? 0,
      costPrice: this.toNumber(product.costPrice) ?? 0,
      category: product.category,
      brand: product.brand,
      productType: product.productType,
      stock: this.toNumber(product.stock),
      minStock: this.toNumber(product.minStock),
      maxStock: this.toNumber(product.maxStock),
      barcode: product.barcode,
      companyId: product.companyId,
      isActive: product.isActive,
    });

    this.isVariant = !!product.parentProductId;

    if (product.hasVariants && product.id) {
      this.hasVariants = true;
      this.variantsLocked = true;
      this.variantOptionRows = (product.variantOptions || []).map(o => ({ name: o.name, valuesText: o.values.join(', ') }));
      this.loadVariants(product.id);
    }

    this.syncStockControl();
  }

  private resetVariants(): void {
    this.hasVariants = false;
    this.variantsLocked = false;
    this.isVariant = false;
    this.variantOptionRows = [];
    this.variantRows = [];
    this.variantsError = null;
  }

  private loadVariants(parentId: string): void {
    this.loadingVariants = true;
    this.productsService.getProductVariants(parentId).subscribe({
      next: variants => {
        this.variantRows = variants.map(v => ({
          id: v.id,
          attributes: { ...(v.variantAttributes || {}) },
          sku: v.sku,
          price: v.price ?? null,
          costPrice: v.costPrice ?? null,
          stock: v.stock ?? 0,
          barcode: v.barcode || '',
        }));
        this.loadingVariants = false;
        this.emitChange();
      },
      error: () => {
        this.loadingVariants = false;
        this.variantsError = 'No se pudieron cargar las variantes';
        this.emitChange();
      }
    });
  }

  onUpload(event:any) {
      for(let file of event.files) {
          this.uploadedFiles.push(file);
      }

      this.messageService.add({severity: 'info', summary: 'File Uploaded', detail: ''});
  }

  private initializeForm(): void {
    this.productForm = this.fb.group({
      // Información básica
      sku: ['', [Validators.required, Validators.minLength(3)]],
      name: ['', [Validators.required, Validators.minLength(2)]],
      description: ['', [Validators.required, Validators.minLength(10)]],
      
      // Precios
      price: [0, [Validators.required, Validators.min(0)]],
      costPrice: [0, [Validators.required, Validators.min(0)]],
      
      // Categorización
      category: ['', Validators.required],
      brand: ['', Validators.required],
      productType: ['physical', Validators.required],

      
      // Inventario
      stock: [, [Validators.required, Validators.min(0)]],
      minStock: [,],
      maxStock: [, ],
      
      // Imágenes (FormArray)
      images: this.fb.array([]),
      
      // Identificación
      barcode: [''],
      companyId: [this.getStoredTenantId()],

      // Estados
      isActive: [true],
    });

  }

  private getStoredTenantId(): string {
    return isPlatformBrowser(this.platformId) ? (localStorage.getItem('tenant_id') || '') : '';
  }

  private setupFormListener(): void {
    // Al cambiar el tipo se activa o desactiva el stock según corresponda
    this.productForm.get('productType')?.valueChanges.subscribe(() => this.syncStockControl());

    this.productForm.valueChanges
      .pipe(debounceTime(300))
      .subscribe(() => this.emitChange());
  }

  /** Emite el DTO y si el formulario (incluidas las variantes) es válido */
  emitChange(): void {
    this.variantsError = this.hasVariants ? this.validateVariants() : null;
    this.productChange.emit({
      product: this.mapFormToDto(),
      isValid: this.productForm.valid && !this.variantsError && !this.loadingVariants,
    });
  }

  private mapFormToDto(): CreateProductDto {
    const formValue = this.productForm.getRawValue();

    const dto: CreateProductDto = {
      sku: (formValue.sku || '').trim(),
      name: (formValue.name || '').trim(),
      description: (formValue.description || '').trim(),
      // La API valida números (@IsNumber): no enviar strings
      price: this.toNumber(formValue.price) ?? 0,
      costPrice: this.toNumber(formValue.costPrice) || undefined,
      category: formValue.category,
      brand: formValue.brand?.trim() || undefined,
      productType: formValue.productType,
      stock: this.hasVariants || !this.isPhysical ? undefined : this.toNumber(formValue.stock),
      minStock: this.isPhysical ? this.toNumber(formValue.minStock) || undefined : undefined,
      maxStock: this.isPhysical ? this.toNumber(formValue.maxStock) || undefined : undefined,
      images: (formValue.images || []).filter((img: string) => img.trim() !== ''),
      barcode: (formValue.barcode || '').trim() || undefined,
      companyId: formValue.companyId,
      isActive: formValue.isActive
    };

    if (this.hasVariants) {
      dto.variantOptions = this.parsedOptions();
      dto.variants = this.variantRows.map(row => this.mapRowToInput(row));
    }

    return dto;
  }

  private mapRowToInput(row: VariantRow): ProductVariantInput {
    const input: ProductVariantInput = { attributes: { ...row.attributes } };
    if (row.id) input.id = row.id;
    const sku = (row.sku || '').trim().toUpperCase();
    if (sku) input.sku = sku;
    if (row.price !== null && row.price !== undefined) input.price = Number(row.price);
    if (row.costPrice !== null && row.costPrice !== undefined) input.costPrice = Number(row.costPrice);
    if (row.stock !== null && row.stock !== undefined) input.stock = Number(row.stock);
    const barcode = (row.barcode || '').trim();
    if (barcode) input.barcode = barcode;
    return input;
  }

  // ==========================================================================
  // VARIANTES
  // ==========================================================================

  toggleVariants(enabled: boolean): void {
    this.hasVariants = enabled;
    if (enabled && this.variantOptionRows.length === 0) {
      this.variantOptionRows = [{ name: 'Talla', valuesText: '' }];
    }
    this.syncStockControl();
    this.emitChange();
  }

  /**
   * El stock se ingresa solo en productos físicos sin variantes: con variantes se ingresa por
   * variante, y los servicios y productos digitales no llevan stock.
   */
  private syncStockControl(): void {
    const stock = this.productForm.get('stock');
    if (!stock) return;
    if (this.hasVariants || !this.isPhysical) {
      stock.disable({ emitEvent: false });
    } else {
      stock.enable({ emitEvent: false });
    }
    for (const name of ['minStock', 'maxStock']) {
      const control = this.productForm.get(name);
      if (!this.isPhysical) control?.disable({ emitEvent: false });
      else control?.enable({ emitEvent: false });
    }
  }

  addOption(): void {
    this.variantOptionRows.push({ name: '', valuesText: '' });
    this.emitChange();
  }

  removeOption(index: number): void {
    this.variantOptionRows.splice(index, 1);
    this.emitChange();
  }

  /** Atributos con nombre y al menos un valor, sin valores repetidos */
  parsedOptions(): ProductVariantOption[] {
    const result: ProductVariantOption[] = [];
    for (const row of this.variantOptionRows) {
      const name = (row.name || '').trim();
      if (!name) continue;
      const values: string[] = [];
      for (const raw of (row.valuesText || '').split(',')) {
        const value = raw.trim();
        if (value && !values.some(v => v.toLowerCase() === value.toLowerCase())) {
          values.push(value);
        }
      }
      if (values.length) result.push({ name, values });
    }
    return result;
  }

  combinationCount(): number {
    const options = this.parsedOptions();
    return options.length ? options.reduce((acc, o) => acc * o.values.length, 1) : 0;
  }

  /**
   * Crea una fila por cada combinación. Conserva las filas que ya existían
   * (con su SKU, precio y stock) y quita las combinaciones que ya no aplican.
   */
  generateVariants(): void {
    const options = this.parsedOptions();
    if (!options.length) {
      this.messageService.add({ severity: 'warn', summary: 'Variantes', detail: 'Agrega al menos un atributo con valores' });
      return;
    }
    const total = this.combinationCount();
    if (total > MAX_COMBINATIONS) {
      this.messageService.add({ severity: 'warn', summary: 'Variantes', detail: `Son ${total} combinaciones (máximo ${MAX_COMBINATIONS})` });
      return;
    }

    let combos: Record<string, string>[] = [{}];
    for (const option of options) {
      combos = combos.flatMap(combo => option.values.map(value => ({ ...combo, [option.name]: value })));
    }

    const previous = new Map(this.variantRows.map(row => [this.comboKey(row.attributes, options), row]));
    const kept = new Set<string>();
    this.variantRows = combos.map(attributes => {
      const key = this.comboKey(attributes, options);
      const existing = previous.get(key);
      if (existing) kept.add(key);
      return existing
        ? { ...existing, attributes }
        : { attributes, sku: '', price: null, costPrice: null, stock: null, barcode: '' };
    });

    const removedSaved = [...previous.entries()].filter(([key, row]) => row.id && !kept.has(key)).length;
    if (removedSaved > 0) {
      this.messageService.add({
        severity: 'info',
        summary: 'Variantes',
        detail: `${removedSaved} variante(s) se descontinuarán al guardar (conservan su historial)`,
      });
    }
    this.emitChange();
  }

  removeVariantRow(index: number): void {
    this.variantRows.splice(index, 1);
    this.emitChange();
  }

  /** "38 / Negro" en el orden de los atributos */
  variantLabel(row: VariantRow): string {
    const options = this.parsedOptions();
    const values = options.length
      ? options.map(o => this.attributeValue(row.attributes, o.name)).filter(Boolean)
      : Object.values(row.attributes);
    return values.join(' / ') || '—';
  }

  /** SKU que generará el backend si se deja vacío */
  skuPlaceholder(row: VariantRow): string {
    const parentSku = (this.productForm.get('sku')?.value || '').trim().toUpperCase();
    const parts = this.parsedOptions()
      .map(o => this.attributeValue(row.attributes, o.name)
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toUpperCase().replace(/[^A-Z0-9]/g, ''))
      .filter(Boolean);
    return [parentSku || 'SKU', ...parts].join('-').slice(0, 50);
  }

  totalVariantStock(): number {
    return this.variantRows.reduce((sum, row) => sum + (Number(row.stock) || 0), 0);
  }

  private validateVariants(): string | null {
    if (this.loadingVariants) return null;
    const options = this.parsedOptions();
    if (!options.length) return 'Agrega al menos un atributo (ej: Talla) con sus valores';

    const names = options.map(o => o.name.toLowerCase());
    if (new Set(names).size !== names.length) return 'Hay atributos con el mismo nombre';

    if (!this.variantRows.length) return 'Pulsa "Generar combinaciones" para crear las variantes';

    for (const row of this.variantRows) {
      const stale = Object.keys(row.attributes).length !== options.length || options.some(option => {
        const value = this.attributeValue(row.attributes, option.name);
        return !value || !option.values.some(v => v.toLowerCase() === value.toLowerCase());
      });
      if (stale) return 'Cambiaste los atributos: pulsa "Generar combinaciones" para actualizar la lista';

      const sku = (row.sku || '').trim();
      if (sku && !/^[A-Za-z0-9_-]{3,50}$/.test(sku)) {
        return `SKU inválido "${sku}": de 3 a 50 caracteres, solo letras, números, - y _`;
      }
    }

    const skus = this.variantRows.map(r => (r.sku || '').trim().toUpperCase()).filter(Boolean);
    if (new Set(skus).size !== skus.length) return 'Hay variantes con el mismo SKU';

    return null;
  }

  /** '' / null / undefined → undefined; "49990.00" → 49990 */
  private toNumber(value: unknown): number | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }

  private attributeValue(attributes: Record<string, string>, name: string): string {
    const entry = Object.entries(attributes || {}).find(([k]) => k.toLowerCase() === name.toLowerCase());
    return entry ? String(entry[1] ?? '').trim() : '';
  }

  private comboKey(attributes: Record<string, string>, options: ProductVariantOption[]): string {
    return options.map(o => this.attributeValue(attributes, o.name).toLowerCase()).join('\u0000');
  }

  formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }
  
  isImage(file: File): boolean {
    return file.type.startsWith('image/');
  }
}
