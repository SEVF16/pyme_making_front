import { Component, inject, input, OnChanges, OnInit, output, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { InputComponent } from '../../../shared/components/input/input.component';
import { Option, SelectLibComponent } from '../../../shared/components/select-lib/select-lib.component';
import { MaskConfig } from '../../../shared/components/input/interfaces/mask-config.interface';
import { DataChangeEvent } from '../../../shared/interfaces/data-change-event.interface';
import { ICreateUserInvitationDto, IUser, USER_ROLE_LABELS } from '../../../interfaces/users/users.interfaces';
import { debounceTime } from 'rxjs';

@Component({
  selector: 'app-user-form',
  standalone: true,
  imports: [CommonModule, InputComponent, SelectLibComponent],
  templateUrl: './user-form.component.html',
  styleUrl: './user-form.component.scss'
})
export class UserFormComponent implements OnInit, OnChanges {
  private fb = inject(FormBuilder);
  private platformId = inject(PLATFORM_ID);

  public phoneMask: MaskConfig = {
    mask: '00000000',
    dropSpecialCharacters: true,
    prefix: '+56 9 '
  };

  user = input<IUser | null>(null);
  userChange = output<DataChangeEvent<ICreateUserInvitationDto>>();

  userForm!: FormGroup;
  roleOptions: Option[] = Object.entries(USER_ROLE_LABELS).map(([value, label]) => ({ value, label }));

  ngOnInit(): void {
    this.initializeForm();
    this.setupFormListener();
    this.applyUser(this.user());
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['user'] && this.userForm) {
      this.applyUser(this.user());
    }
  }

  private initializeForm(): void {
    this.userForm = this.fb.group({
      firstName: ['', [Validators.required, Validators.minLength(2)]],
      lastName: ['', [Validators.required, Validators.minLength(2)]],
      email: [{ value: '', disabled: false }, [Validators.required, Validators.email]],
      phone: ['', [Validators.pattern(/^\+?[\d\s-]+$/)]],
      role: ['', Validators.required],
      companyId: [this.getStoredTenantId()],
    });
  }

  private applyUser(user: IUser | null): void {
    if (!user) {
      this.userForm.reset({ companyId: this.getStoredTenantId() });
      this.userForm.get('email')?.enable();
      return;
    }

    this.userForm.patchValue({
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      companyId: user.companyId,
    });

    // El email no se puede modificar una vez creado el usuario
    this.userForm.get('email')?.disable();
  }

  private getStoredTenantId(): string {
    return isPlatformBrowser(this.platformId) ? (localStorage.getItem('tenant_id') || '') : '';
  }

  private setupFormListener(): void {
    this.userForm.valueChanges
      .pipe(debounceTime(300))
      .subscribe(() => {
        const dto = this.mapFormToDto();
        this.userChange.emit({
          data: dto,
          isValid: this.userForm.valid
        });
      });
  }

  private mapFormToDto(): ICreateUserInvitationDto {
    const formValue = this.userForm.getRawValue();

    return {
      companyId: formValue.companyId,
      firstName: (formValue.firstName || '').trim(),
      lastName: (formValue.lastName || '').trim(),
      email: (formValue.email || '').trim(),
      phone: (formValue.phone || '').trim() || undefined,
      role: formValue.role,
    };
  }
}
