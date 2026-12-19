import { Component, inject, input, OnChanges, OnInit, output, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { InputComponent } from '../../../shared/components/input/input.component';
import { Option, SelectLibComponent } from '../../../shared/components/select-lib/select-lib.component';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { ToastModule } from 'primeng/toast';
import { FileUploadModule } from 'primeng/fileupload';
import { MessageService } from 'primeng/api';
import { CreateProductDto, Product, ProductChangeEvent, } from '../../../interfaces/product.interfaces';
import { debounceTime, filter, startWith, tap } from 'rxjs';
import { DataChangeEvent } from '../../../shared/interfaces/data-change-event.interface';

/** Evento compatible con el listado (product) y con el detalle de producto (data) */
export type ProductFormChange = ProductChangeEvent & DataChangeEvent<CreateProductDto>;


interface UploadEvent {
    originalEvent: Event;
    files: File[];
}
@Component({
  selector: 'app-product-form',
  standalone: true,
  imports: [InputComponent, SelectLibComponent, FileUploadModule, ToastModule, CommonModule],
     providers: [MessageService],
  templateUrl: './product-form.component.html',
  styleUrl: './product-form.component.scss'
})
export class ProductFormComponent implements OnInit, OnChanges {
  private fb = inject(FormBuilder);
  private platformId = inject(PLATFORM_ID);

  product = input<Product | null>(null);
  /** Alias usado por la página de detalle de producto */
  productData = input<Product | CreateProductDto | null>(null);

  productForm!: FormGroup;
  categories: Option[] = [
    { label: 'Electrónicos', value: 'electronics' },
    { label: 'Ropa', value: 'clothing' }
  ];
  uploadedFiles: any[] = [];
  productChange = output<ProductFormChange>();
  constructor(private messageService: MessageService) {}

  ngOnInit(): void {
    this.initializeForm();
    this.setupFormListener();
    this.applyProduct(this.currentProduct());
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
    if (!product) {
      this.productForm.reset({
        productType: 'physical',
        isActive: true,
      });
      return;
    }

    this.productForm.patchValue({
      sku: product.sku,
      name: product.name,
      description: product.description,
      price: product.price,
      costPrice: product.costPrice ?? 0,
      category: product.category,
      brand: product.brand,
      productType: product.productType,
      stock: product.stock,
      minStock: product.minStock,
      maxStock: product.maxStock,
      barcode: product.barcode,
      companyId: product.companyId,
      isActive: product.isActive,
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
  this.productForm.valueChanges
    .pipe(
      debounceTime(300)
    )
    .subscribe(() => {
      const dto = this.mapFormToDto();
      this.productChange.emit({
        product: dto,
        data: dto,
        isValid: this.productForm.valid
      });
    });
  }

  private mapFormToDto(): CreateProductDto {
    const formValue = this.productForm.getRawValue();

    const dto: CreateProductDto = {
      sku: formValue.sku.trim(),
      name: formValue.name.trim(),
      description: formValue.description.trim(),
      price: Number(formValue.price) || 0,
      costPrice: formValue.costPrice ? Number(formValue.costPrice) : undefined,
      category: formValue.category,
      brand: formValue.brand?.trim() || undefined,
      productType: formValue.productType,
      stock: Number(formValue.stock) || 0,
      minStock: formValue.minStock ? Number(formValue.minStock) : undefined,
      maxStock: formValue.maxStock ? Number(formValue.maxStock) : undefined,
      images: (formValue.images || []).filter((img: string) => img.trim() !== ''),
      barcode: (formValue.barcode || '').trim() || undefined,
      companyId: formValue.companyId,
      isActive: formValue.isActive
    };

    return dto;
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
