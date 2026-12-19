import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { InputNumberModule } from 'primeng/inputnumber';
import { CheckboxModule } from 'primeng/checkbox';
import { Subscription } from 'rxjs';
import { CreateWarehouseDto, Warehouse } from '../../../../interfaces/inventory.interfaces';

export interface WarehouseFormChange {
  value: CreateWarehouseDto;
  valid: boolean;
}

@Component({
  selector: 'app-warehouse-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, InputTextModule, InputTextareaModule, InputNumberModule, CheckboxModule],
  templateUrl: './warehouse-form.component.html',
})
export class WarehouseFormComponent implements OnChanges, OnDestroy {
  @Input() warehouse: Warehouse | null = null;
  @Output() formChange = new EventEmitter<WarehouseFormChange>();

  form: FormGroup;
  private sub: Subscription;

  constructor(private fb: FormBuilder) {
    this.form = this.fb.group({
      name: ['', [Validators.required, Validators.maxLength(100)]],
      code: ['', [Validators.required, Validators.maxLength(50), Validators.pattern(/^[A-Za-z0-9_-]+$/)]],
      location: ['', [Validators.maxLength(100)]],
      address: ['', [Validators.maxLength(255)]],
      description: ['', [Validators.maxLength(200)]],
      capacity: [null, [Validators.min(0)]],
      isDefault: [false],
    });

    this.sub = this.form.valueChanges.subscribe(() => this.emit());
  }

  get isEdit(): boolean {
    return !!this.warehouse?.id;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['warehouse']) {
      const w = this.warehouse;
      this.form.reset({
        name: w?.name ?? '',
        code: w?.code ?? '',
        location: w?.location ?? '',
        address: w?.address ?? '',
        description: w?.description ?? '',
        capacity: w?.capacity ?? null,
        isDefault: w?.isDefault ?? false,
      }, { emitEvent: false });

      const code = this.form.get('code')!;
      const isDefault = this.form.get('isDefault')!;
      if (this.isEdit) {
        code.disable({ emitEvent: false });
        isDefault.disable({ emitEvent: false });
      } else {
        code.enable({ emitEvent: false });
        isDefault.enable({ emitEvent: false });
      }
      this.emit();
    }
  }

  /** El código se normaliza en mayúsculas (igual que el backend) */
  normalizeCode(): void {
    const ctrl = this.form.get('code')!;
    const value = (ctrl.value || '').toUpperCase().replace(/\s+/g, '-');
    if (value !== ctrl.value) ctrl.setValue(value);
  }

  isInvalid(name: string): boolean {
    const c = this.form.get(name);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  markAllAsTouched(): void {
    this.form.markAllAsTouched();
  }

  private emit(): void {
    const raw = this.form.getRawValue();
    this.formChange.emit({
      valid: this.form.valid || (this.isEdit && this.form.get('name')!.valid && this.form.get('capacity')!.valid),
      value: {
        name: raw.name,
        code: (raw.code || '').toUpperCase(),
        location: raw.location,
        address: raw.address,
        description: raw.description,
        capacity: raw.capacity ?? undefined,
        isDefault: this.isEdit ? undefined : !!raw.isDefault,
      },
    });
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }
}
