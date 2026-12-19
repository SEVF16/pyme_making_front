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
  SUPPLIER_BUSINESS_TYPE_LABELS,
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

  regions: Option[] = [
    { value: 'metropolitana', label: 'Región Metropolitana' },
    { value: 'valparaiso', label: 'Valparaíso' }
  ];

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
      companyId: [this.getStoredTenantId()],
    });
  }

  private applySupplier(supplier: ISupplier | null): void {
    if (!supplier) {
      this.supplierForm.reset({ companyId: this.getStoredTenantId() });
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
    };
  }
}
