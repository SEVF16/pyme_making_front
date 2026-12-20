// project-form.component.ts
import { Component, EventEmitter, Input, OnInit, Output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { ProjectsService } from '../../../services/projects/projects.service';
import { CustomersService } from '../../../services/customers/customers.service';
import { ProductsService } from '../../../services/products/products.service';
import {
  CreateProjectDto,
  ProjectResponseDto,
  PROJECT_BILLING_TYPE_LABELS
} from '../../../interfaces/project.interfaces';
import { compactPayload } from '../../../shared/utils/form-payload.util';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { ICustomer } from '../../../interfaces/customers/customers.interfaces';
import { Product } from '../../../interfaces/product.interfaces';
import { ApiPaginatedResponse } from '../../../interfaces/api-response.interfaces';
import { InputComponent } from '../../../shared/components/input/input.component';
import { SelectLibComponent, Option } from '../../../shared/components/select-lib/select-lib.component';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { ButtonConfig } from '../../../shared/components/buttonlib/interfaces/button.interface';
import { ArrowLeft, Save, LucideAngularModule } from 'lucide-angular';

@Component({
  selector: 'app-project-form',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    InputComponent,
    SelectLibComponent,
    ButtonLibComponent,
    LucideAngularModule
  ],
  templateUrl: './project-form.component.html',
  styleUrl: './project-form.component.scss'
})
export class ProjectFormComponent implements OnInit {
  readonly ArrowLeftIcon = ArrowLeft;
  readonly SaveIcon = Save;

  projectForm!: FormGroup;
  isEditMode = signal<boolean>(false);
  loading = signal<boolean>(false);

  /** Panel lateral: id del proyecto a editar (null = nuevo) */
  @Input() recordId: string | null = null;
  /** Se guardó: entrega el id del proyecto */
  @Output() saved = new EventEmitter<string>();
  @Output() cancelled = new EventEmitter<void>();
  loadingOptions = signal<boolean>(false);
  error = signal<string | null>(null);

  customerOptions = signal<Option[]>([]);
  productOptions = signal<Option[]>([]);

  billingTypeOptions = signal<Option[]>(
    Object.entries(PROJECT_BILLING_TYPE_LABELS).map(([value, label]) => ({
      value,
      label
    }))
  );

  backButtonConfig: ButtonConfig = {
    variant: 'outline',
    size: 'md',
    icon: this.ArrowLeftIcon,
    text: 'Cancelar',
    iconPosition: 'left'
  };

  saveButtonConfig: ButtonConfig = {
    variant: 'primary',
    size: 'md',
    icon: this.SaveIcon,
    text: 'Guardar',
    iconPosition: 'left'
  };

  constructor(
    private fb: FormBuilder,
    private projectsService: ProjectsService,
    private customersService: CustomersService,
    private productsService: ProductsService,
  ) {
    this.initForm();
  }

  ngOnInit(): void {
    this.loadCustomers();
    this.loadServiceProducts();

    if (this.recordId) {
      this.isEditMode.set(true);
      this.loadProject(this.recordId);
    }
  }

  /** Edición (PUT /projects/:id): solo proyectos pendientes */
  private loadProject(id: string): void {
    this.loading.set(true);
    this.projectsService.getProjectById(id).subscribe({
      next: (project: ProjectResponseDto) => {
        if (project.status !== 'pending') {
          this.error.set('Solo se pueden editar proyectos pendientes (aún no iniciados)');
        }
        const toInput = (d: Date | string | null) => d ? String(d).slice(0, 10) : '';
        this.projectForm.patchValue({
          name: project.name,
          description: project.description || '',
          customerId: project.customerId,
          productId: project.productId,
          billingType: project.billingType,
          soldPrice: Number(project.soldPrice) || 0,
          estimatedHours: project.estimatedHours ?? null,
          startDate: toInput(project.startDate),
          dueDate: toInput(project.dueDate),
          contactPerson: project.contactPerson || '',
          contactEmail: project.contactEmail || '',
        });
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar el proyecto'));
        this.loading.set(false);
      }
    });
  }

  initForm(): void {
    this.projectForm = this.fb.group({
      name: ['', Validators.required],
      description: [''],
      customerId: ['', Validators.required],
      productId: ['', Validators.required],
      billingType: ['fixed_price', Validators.required],
      soldPrice: [0, [Validators.required, Validators.min(0)]],
      estimatedHours: [null, [Validators.min(0)]],
      startDate: [''],
      dueDate: [''],
      contactPerson: [''],
      contactEmail: ['', Validators.email]
    });
  }

  loadCustomers(): void {
    this.loadingOptions.set(true);
    this.customersService.getCustomers({ limit: 100, offset: 0 }).subscribe({
      next: (response: ApiPaginatedResponse<ICustomer>) => {
        const customers = response.data?.result || [];
        this.customerOptions.set(
          customers.map((c: ICustomer) => ({
            value: c.id,
            label: `${c.firstName} ${c.lastName}`.trim()
          }))
        );
        this.loadingOptions.set(false);
      },
      error: () => {
        this.loadingOptions.set(false);
      }
    });
  }

  loadServiceProducts(): void {
    this.productsService.getProductsSummary({ limit: 100, offset: 0, productType: 'service' }).subscribe({
      next: (response: ApiPaginatedResponse<Product>) => {
        const products = response.data?.result || [];
        const serviceProducts = products.filter((p: Product) => p.productType === 'service');
        this.productOptions.set(
          serviceProducts.map((p: Product) => ({
            value: p.id,
            label: p.name
          }))
        );
      },
      error: () => {
        // Silenciar: el select quedará vacío si falla
      }
    });
  }

  onSubmit(): void {
    if (this.projectForm.invalid) {
      this.projectForm.markAllAsTouched();
      this.error.set('Por favor complete todos los campos requeridos');
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    const formValue = this.projectForm.value;
    const dto: CreateProjectDto = {
      name: formValue.name,
      description: formValue.description || undefined,
      customerId: formValue.customerId,
      productId: formValue.productId,
      billingType: formValue.billingType || undefined,
      soldPrice: parseFloat(formValue.soldPrice),
      estimatedHours: formValue.estimatedHours ? parseFloat(formValue.estimatedHours) : undefined,
      startDate: formValue.startDate || undefined,
      dueDate: formValue.dueDate || undefined,
      contactPerson: formValue.contactPerson || undefined,
      contactEmail: formValue.contactEmail || undefined
    };

    const request$ = this.isEditMode() && this.recordId
      ? this.projectsService.updateProject(this.recordId, compactPayload(dto))
      : this.projectsService.createProject(compactPayload(dto));

    request$.subscribe({
      next: (result) => {
        this.loading.set(false);
        this.saved.emit(result.id);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, this.isEditMode() ? 'Error al guardar el proyecto' : 'Error al crear el proyecto'));
        this.loading.set(false);
      }
    });
  }

  goBack(): void {
    this.cancelled.emit();
  }
}
