import { Component, inject, input, OnChanges, OnInit, output, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { InputComponent } from '../../../shared/components/input/input.component';
import { Option, SelectLibComponent } from '../../../shared/components/select-lib/select-lib.component';
import { MaskConfig } from '../../../shared/components/input/interfaces/mask-config.interface';
import { DataChangeEvent } from '../../../shared/interfaces/data-change-event.interface';
import {
  ICreateSupplierDto,
  ISupplier,
  PaymentTermType,
  SUPPLIER_BUSINESS_TYPE_LABELS,
  SUPPLIER_STATUS_LABELS,
} from '../../../interfaces/suppliers/suppliers.interfaces';
import { debounceTime } from 'rxjs';

@Component({
  selector: 'app-supplier-form',
  standalone: true,
  imports: [CommonModule, InputComponent, SelectLibComponent],
  templateUrl: './supplier-form.component.html',
  styleUrl: './supplier-form.component.scss'
})
export class SupplierFormComponent implements OnInit, OnChanges {
  private fb = inject(FormBuilder);
  private platformId = inject(PLATFORM_ID);

  public rutMask: MaskConfig = {
    mask: '00.000.000-0',
    specialCharacters: ['.', '-']
  };
  public phoneMask: MaskConfig = {
    mask: '00000000',
    dropSpecialCharacters: true,
    prefix: '+56 9 '
  };

  supplier = input<ISupplier | null>(null);
  supplierChange = output<DataChangeEvent<ICreateSupplierDto>>();

  supplierForm!: FormGroup;
  businessTypeOptions: Option[] = Object.entries(SUPPLIER_BUSINESS_TYPE_LABELS).map(([value, label]) => ({ value, label }));

  /** Regiones de Chile; el valor guardado es el nombre completo */
  regions: Option[] = [
    'Región de Arica y Parinacota', 'Región de Tarapacá', 'Región de Antofagasta', 'Región de Atacama',
    'Región de Coquimbo', 'Región de Valparaíso', 'Región Metropolitana', "Región de O'Higgins",
    'Región del Maule', 'Región de Ñuble', 'Región del Biobío', 'Región de La Araucanía',
    'Región de Los Ríos', 'Región de Los Lagos', 'Región de Aysén', 'Región de Magallanes',
  ].map(name => ({ value: name, label: name }));

  paymentTermOptions: Option[] = [
    { value: 'IMMEDIATE', label: 'Contado' },
    { value: 'NET', label: 'Neto (a N días)' },
    { value: 'END_OF_MONTH', label: 'Fin de mes (más N días)' },
    { value: 'ADVANCE', label: 'Anticipado' },
  ];

  statusOptions: Option[] = Object.entries(SUPPLIER_STATUS_LABELS).map(([value, label]) => ({ value, label }));

  /** Al editar se puede cambiar el estado del proveedor */
  get isEditing(): boolean {
    return !!this.supplier();
  }

  /** Los días solo aplican a plazos distintos de contado y anticipado */
  get paymentDaysApply(): boolean {
    const type = this.supplierForm?.get('paymentTermType')?.value;
    return type === 'NET' || type === 'END_OF_MONTH';
  }

  ngOnInit(): void {
    this.initializeForm();
    this.setupFormListener();
    this.applySupplier(this.supplier());
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['supplier'] && this.supplierForm) {
      this.applySupplier(this.supplier());
    }
  }

  private initializeForm(): void {
    this.supplierForm = this.fb.group({
      rut: [{ value: '', disabled: false }, [Validators.required]],
      firstName: ['', [Validators.required, Validators.minLength(2)]],
      lastName: [''],
      email: ['', [Validators.required, Validators.email]],
      phone: ['', [Validators.required, Validators.pattern(/^\+?[\d\s-]+$/)]],
      address: ['', Validators.required],
      city: ['', Validators.required],
      region: ['', Validators.required],
      postalCode: ['', []],
      businessType: ['', Validators.required],
      supplierCode: [''],
      website: ['', Validators.pattern(/^(https?:\/\/)?([\da-z\.-]+)\.([a-z\.]{2,6})([\/\w \.-]*)*\/?$/)],
      // Condiciones comerciales
      paymentTermType: [''],
      paymentTermDays: [30, [Validators.min(0), Validators.max(365)]],
      supplierRating: [null, [Validators.min(0), Validators.max(5)]],
      minimumOrderAmount: [null, [Validators.min(0)]],
      deliveryLeadTimeDays: [null, [Validators.min(1), Validators.max(365)]],
      status: ['active'],
      companyId: [this.getStoredTenantId()],
    });
  }

  private applySupplier(supplier: ISupplier | null): void {
    if (!supplier) {
      this.supplierForm.reset({ companyId: this.getStoredTenantId(), paymentTermDays: 30, status: 'active' });
      this.supplierForm.get('rut')?.enable();
      return;
    }

    this.supplierForm.patchValue({
      rut: supplier.rut,
      firstName: supplier.firstName,
      lastName: supplier.lastName,
      email: supplier.email,
      phone: supplier.phone,
      address: supplier.address,
      city: supplier.city,
      region: supplier.region,
      postalCode: supplier.postalCode,
      businessType: supplier.businessType,
      supplierCode: supplier.supplierCode,
      website: supplier.website || '',
      paymentTermType: supplier.paymentTerms?.type || '',
      paymentTermDays: supplier.paymentTerms?.days ?? 30,
      supplierRating: supplier.supplierRating != null ? Number(supplier.supplierRating) : null,
      minimumOrderAmount: supplier.minimumOrderAmount != null ? Number(supplier.minimumOrderAmount) : null,
      deliveryLeadTimeDays: supplier.deliveryLeadTimeDays ?? null,
      status: supplier.status || 'active',
    });

    // El RUT no se puede modificar una vez creado el proveedor
    this.supplierForm.get('rut')?.disable();
  }

  private getStoredTenantId(): string {
    return isPlatformBrowser(this.platformId) ? (localStorage.getItem('tenant_id') || '') : '';
  }

  private setupFormListener(): void {
    this.supplierForm.valueChanges
      .pipe(debounceTime(300))
      .subscribe(() => {
        const dto = this.mapFormToDto();
        this.supplierChange.emit({
          data: dto,
          isValid: this.supplierForm.valid
        });
      });
  }

  private mapFormToDto(): ICreateSupplierDto {
    const formValue = this.supplierForm.getRawValue();

    return {
      rut: (formValue.rut || '').trim(),
      firstName: (formValue.firstName || '').trim(),
      lastName: (formValue.lastName || '').trim() || undefined,
      email: (formValue.email || '').trim(),
      phone: (formValue.phone || '').trim(),
      address: (formValue.address || '').trim(),
      city: (formValue.city || '').trim(),
      region: formValue.region,
      postalCode: (formValue.postalCode || '').trim(),
      businessType: formValue.businessType,
      companyId: formValue.companyId,
      website: (formValue.website || '').trim() || undefined,
      supplierCode: (formValue.supplierCode || '').trim() || undefined,
      paymentTerms: this.buildPaymentTerms(formValue),
      supplierRating: this.toNumber(formValue.supplierRating),
      minimumOrderAmount: this.toNumber(formValue.minimumOrderAmount),
      deliveryLeadTimeDays: this.toNumber(formValue.deliveryLeadTimeDays),
      // El estado solo se envía al editar un proveedor existente
      status: this.isEditing ? formValue.status : undefined,
    };
  }

  /** Plazo de pago: contado y anticipado van con 0 días; neto y fin de mes con los días indicados */
  private buildPaymentTerms(formValue: any): ICreateSupplierDto['paymentTerms'] {
    const type = formValue.paymentTermType as PaymentTermType | '';
    if (!type) return undefined;
    const days = type === 'NET' || type === 'END_OF_MONTH' ? Number(formValue.paymentTermDays) || 0 : 0;
    return { type, days };
  }

  private toNumber(value: unknown): number | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
}
