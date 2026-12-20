import { CommonModule } from '@angular/common';
import { Component, Input, Optional, Self } from '@angular/core';
import { AbstractControl, ControlValueAccessor, FormControl, NgControl, ReactiveFormsModule } from '@angular/forms';
import { DropdownModule } from 'primeng/dropdown';

export interface Option {
  label: string;
  value: any;
}

/**
 * Selector (p-dropdown) que acepta el control de dos formas:
 *   <app-select-lib [control]="form.get('campo')">
 *   <app-select-lib formControlName="campo">
 *
 * Con formControlName actúa como ControlValueAccessor "de paso": el dropdown
 * interno se enlaza al mismo FormControl, así que valor, validación y estado
 * se sincronizan sin lógica propia.
 */
@Component({
  selector: 'app-select-lib',
  standalone: true,
  imports: [DropdownModule, ReactiveFormsModule, CommonModule],
  templateUrl: './select-lib.component.html',
  styleUrl: './select-lib.component.scss'
})
export class SelectLibComponent implements ControlValueAccessor {
  @Input() label: string = '';
  @Input() placeholder: string = 'Selecciona una opción';
  @Input() options: Option[] = [];
  @Input() disabled: boolean = false;
  @Input() filter: boolean = false;
  @Input() showClear: boolean = false;
  @Input() control?: AbstractControl | null = null;

  selectId = `simple-select-${Math.random().toString(36).substr(2, 9)}`;

  constructor(@Optional() @Self() private readonly ngControl: NgControl | null) {
    if (this.ngControl) {
      this.ngControl.valueAccessor = this;
    }
  }

  /** Control efectivo: el de [control] o el de formControlName */
  get boundControl(): FormControl | null {
    return ((this.control ?? this.ngControl?.control) as FormControl) ?? null;
  }

  // ControlValueAccessor: el dropdown interno ya escribe y lee el mismo FormControl
  writeValue(): void {}
  registerOnChange(): void {}
  registerOnTouched(): void {}
  setDisabledState(): void {}

  hasRequiredValidator(): boolean {
    const control = this.boundControl;
    if (!control?.validator) return false;
    const validator = control.validator({} as AbstractControl);
    return !!(validator && validator['required']);
  }

  hasError(): boolean {
    const control = this.boundControl;
    return !!(control && control.invalid && (control.dirty || control.touched));
  }

  getErrorMessage(): string {
    const errors = this.boundControl?.errors;
    if (!errors) return '';
    if (errors['required']) return `${this.label || 'Este campo'} es requerido`;
    return 'Campo inválido';
  }

  getClasses(): string {
    return this.hasError() ? 'ng-invalid ng-dirty' : '';
  }
}
