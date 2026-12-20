// invoice-form.component.ts
import { Component, EventEmitter, Input, OnInit, Output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormArray, Validators, ReactiveFormsModule } from '@angular/forms';
import { InvoicesService } from '../../../services/invoices/invoices.service';
import { CustomersService } from '../../../services/customers/customers.service';
import { TenantConfigService } from '../../../services/tenant-config/tenant-config.service';
import { ICustomer } from '../../../interfaces/customers/customers.interfaces';
import {
  CreateInvoiceDto,
  InvoiceType,
  PaymentMethod,
  INVOICE_TYPE_LABELS,
  PAYMENT_METHOD_LABELS
} from '../../../interfaces/invoice.interfaces';
import { InputComponent } from '../../../shared/components/input/input.component';
import { SelectLibComponent, Option } from '../../../shared/components/select-lib/select-lib.component';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { ButtonConfig } from '../../../shared/components/buttonlib/interfaces/button.interface';
import { Save, X, Plus, Trash2, LucideAngularModule } from 'lucide-angular';
import { compactPayload } from '../../../shared/utils/form-payload.util';
import { concat, Observable, last, switchMap, of } from 'rxjs';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';

@Component({
  selector: 'app-invoice-form',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    InputComponent,
    SelectLibComponent,
    ButtonLibComponent,
    LucideAngularModule
  ],
  templateUrl: './invoice-form.component.html',
  styleUrl: './invoice-form.component.scss'
})
export class InvoiceFormComponent implements OnInit {
  readonly SaveIcon = Save;
  readonly XIcon = X;
  readonly PlusIcon = Plus;
  readonly Trash2Icon = Trash2;

  invoiceForm!: FormGroup;
  loading = signal<boolean>(false);
  error = signal<string | null>(null);
  isEditMode = false;
  invoiceId: string | null = null;

  /** Ítems que tenía la factura al abrirla (para saber cuáles se quitaron) */
  private originalItemIds: string[] = [];

  /** Panel lateral: id de la factura a editar (null = nueva) */
  @Input() recordId: string | null = null;
  /** Cliente preseleccionado al crear (desde su ficha) */
  @Input() presetCustomerId: string | null = null;
  /** Se guardó: entrega el id de la factura */
  @Output() saved = new EventEmitter<string>();
  @Output() cancelled = new EventEmitter<void>();

  // Options para selects
  invoiceTypeOptions: Option[] = Object.entries(INVOICE_TYPE_LABELS).map(([value, label]) => ({
    label,
    value
  }));

  paymentMethodOptions: Option[] = Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({
    label,
    value
  }));

  /** Clientes registrados: la factura de venta exige uno (la boleta no) */
  customerOptions = signal<Option[]>([]);
  private customersById = new Map<string, ICustomer>();

  // Botones
  saveButtonConfig: ButtonConfig = {
    variant: 'primary',
    size: 'md',
    icon: this.SaveIcon,
    text: 'Guardar Factura',
    iconPosition: 'left'
  };

  cancelButtonConfig: ButtonConfig = {
    variant: 'outline',
    size: 'md',
    icon: this.XIcon,
    text: 'Cancelar',
    iconPosition: 'left'
  };

  addItemButtonConfig: ButtonConfig = {
    variant: 'outline',
    size: 'sm',
    icon: this.PlusIcon,
    text: 'Agregar Ítem',
    iconPosition: 'left'
  };

  constructor(
    private fb: FormBuilder,
    private invoicesService: InvoicesService,
    private customersService: CustomersService,
    private tenantConfigService: TenantConfigService,
  ) {}

  ngOnInit(): void {
    this.createForm();
    if (!this.recordId && this.presetCustomerId) {
      this.invoiceForm.get('customerId')?.setValue(this.presetCustomerId, { emitEvent: false });
    }
    this.loadCustomers();
    this.loadEnabledPaymentMethods();
    this.checkEditMode();

    // Al elegir un cliente registrado se completan sus datos
    this.invoiceForm.get('customerId')?.valueChanges.subscribe(id => this.fillCustomerData(id));
  }

  private loadCustomers(): void {
    this.customersService.getCustomers({ limit: 100, offset: 0 }).subscribe({
      next: response => {
        const customers = response.data?.result || [];
        customers.forEach(c => c.id && this.customersById.set(c.id, c));
        // Cliente ya elegido (preseleccionado o de la factura): completar sus datos
        const selected = this.invoiceForm.get('customerId')?.value;
        if (selected && !this.isEditMode) this.fillCustomerData(selected);
        this.customerOptions.set(customers
          .filter(c => !!c.id)
          .map(c => ({ value: c.id, label: `${this.customerName(c)}${c.rut ? ' · ' + c.rut : ''}` }))
          .sort((a, b) => a.label.localeCompare(b.label, 'es')));
      },
      error: () => this.customerOptions.set([]),
    });
  }

  /** Solo los medios de pago habilitados en la configuración de la empresa */
  private loadEnabledPaymentMethods(): void {
    this.tenantConfigService.getCurrentConfig().subscribe({
      next: config => {
        const enabled: string[] = config?.sales?.paymentMethods || [];
        if (!enabled.length) return;
        this.paymentMethodOptions = this.paymentMethodOptions.filter(o => enabled.includes(o.value));
        const control = this.invoiceForm.get('paymentMethod');
        if (!this.isEditMode && control && !enabled.includes(control.value)) {
          control.setValue(enabled[0]);
        }
      },
      error: () => { /* sin configuración: se muestran todos */ },
    });
  }

  private fillCustomerData(id: string | null): void {
    const customer = id ? this.customersById.get(id) : null;
    if (!customer) return;
    this.invoiceForm.get('customerData')?.patchValue({
      name: this.customerName(customer),
      rut: customer.rut || '',
      email: customer.email || '',
      phone: customer.phone || '',
      address: customer.address || '',
    });
  }

  private customerName(c: ICustomer): string {
    return `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.email || 'Cliente';
  }

  createForm(): void {
    this.invoiceForm = this.fb.group({
      type: ['sale', Validators.required],
      customerId: [''],
      customerData: this.fb.group({
        name: ['', Validators.required],
        rut: [''],
        email: ['', Validators.email],
        phone: [''],
        address: ['']
      }),
      issueDate: [this.getTodayDate(), Validators.required],
      dueDate: [''],
      paymentMethod: ['transfer', Validators.required],
      terms: [''],
      notes: [''],
      globalDiscountPercentage: [0, [Validators.min(0), Validators.max(100)]],
      globalDiscountAmount: [0, Validators.min(0)],
      items: this.fb.array([this.createItemForm()])
    });
  }

  createItemForm(): FormGroup {
    return this.fb.group({
      id: [''], // ítem existente (edición)
      productId: [''],
      productSku: [''],
      name: ['', Validators.required],
      description: [''],
      quantity: [1, [Validators.required, Validators.min(0.01)]],
      unitPrice: [0, [Validators.required, Validators.min(0)]],
      discountPercentage: [0, [Validators.min(0), Validators.max(100)]],
      discountAmount: [0, Validators.min(0)],
      taxPercentage: [19, [Validators.min(0), Validators.max(100)]],
      unit: ['unidad']
    });
  }

  get items(): FormArray {
    return this.invoiceForm.get('items') as FormArray;
  }

  addItem(): void {
    this.items.push(this.createItemForm());
  }

  removeItem(index: number): void {
    if (this.items.length > 1) {
      this.items.removeAt(index);
    } else {
      alert('Debe haber al menos un ítem en la factura');
    }
  }

  checkEditMode(): void {
    const id = this.recordId;
    if (id) {
      this.isEditMode = true;
      this.invoiceId = id;
      this.loadInvoice(id);
    }
  }

  loadInvoice(id: string): void {
    this.loading.set(true);
    this.invoicesService.getInvoiceById(id).subscribe({
      next: (response) => {
        const invoice = response.data;
        this.invoiceForm.patchValue({
          type: invoice.type,
          customerId: invoice.customerId,
          customerData: invoice.customerData,
          issueDate: this.formatDateForInput(invoice.issueDate),
          dueDate: invoice.dueDate ? this.formatDateForInput(invoice.dueDate) : '',
          paymentMethod: invoice.paymentMethod,
          terms: invoice.terms,
          notes: invoice.notes,
          globalDiscountPercentage: invoice.globalDiscountPercentage,
          globalDiscountAmount: invoice.globalDiscountAmount
        });

        // Cargar ítems
        this.items.clear();
        this.originalItemIds = invoice.items.map(item => item.id).filter(Boolean) as string[];
        invoice.items.forEach(item => {
          this.items.push(this.fb.group({
            id: [item.id || ''],
            productId: [item.productId || ''],
            productSku: [item.productSku || ''],
            name: [item.name, Validators.required],
            description: [item.description || ''],
            quantity: [item.quantity, [Validators.required, Validators.min(0.01)]],
            unitPrice: [item.unitPrice, [Validators.required, Validators.min(0)]],
            discountPercentage: [item.discountPercentage, [Validators.min(0), Validators.max(100)]],
            discountAmount: [item.discountAmount, Validators.min(0)],
            taxPercentage: [item.taxPercentage, [Validators.min(0), Validators.max(100)]],
            unit: [item.unit || 'unidad']
          }));
        });

        this.loading.set(false);
      },
      error: (error) => {
        this.error.set('Error al cargar la factura');
        this.loading.set(false);
        console.error('Error loading invoice:', error);
      }
    });
  }

  onSubmit(): void {
    if (this.invoiceForm.invalid) {
      this.invoiceForm.markAllAsTouched();
      this.error.set('Por favor complete todos los campos requeridos');
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    const companyId = localStorage.getItem('tenant_id')!;
    // Sin campos vacíos: la API rechaza '' en customerId, dueDate, productId…
    const formValue = compactPayload(this.invoiceForm.value);

    const invoice: CreateInvoiceDto = {
      ...formValue,
      companyId
    };

    if (this.isEditMode && this.invoiceId) {
      // La API actualiza la cabecera sin ítems; los ítems van por sus propios endpoints
      const invoiceId = this.invoiceId;
      const { items, ...header } = formValue;
      this.invoicesService.updateInvoice(invoiceId, header).pipe(
        switchMap(() => this.syncItems(invoiceId, items || []).pipe(last()))
      ).subscribe({
        next: () => {
          this.loading.set(false);
          this.saved.emit(invoiceId);
        },
        error: (error) => {
          this.error.set(apiErrorMessage(error, 'Error al actualizar factura'));
          this.loading.set(false);
        }
      });
    } else {
      // Crear nueva factura
      this.invoicesService.createInvoice(invoice).subscribe({
        next: (response) => {
          this.loading.set(false);
          this.saved.emit(response.data.id);
        },
        error: (error) => {
          this.error.set(apiErrorMessage(error, 'Error al crear factura'));
          this.loading.set(false);
        }
      });
    }
  }

  cancel(): void {
    this.cancelled.emit();
  }

  /**
   * Ítems en edición: actualiza los existentes, agrega los nuevos y elimina los quitados.
   * En secuencia, para que los totales de la factura se recalculen en orden.
   */
  private syncItems(invoiceId: string, items: any[]): Observable<unknown> {
    const keptIds = new Set(items.map(i => i.id).filter(Boolean));
    const ops: Observable<unknown>[] = [
      ...this.originalItemIds
        .filter(id => !keptIds.has(id))
        .map(id => this.invoicesService.deleteItem(invoiceId, id)),
      ...items.map(({ id, ...item }) => id
        ? this.invoicesService.updateItem(invoiceId, id, item)
        : this.invoicesService.addItem(invoiceId, item)),
    ];
    return ops.length ? concat(...ops) : of(null);
  }

  // ===== UTILIDADES =====

  getTodayDate(): string {
    return new Date().toISOString().split('T')[0];
  }

  formatDateForInput(date: Date | string): string {
    if (!date) return '';
    const d = new Date(date);
    return d.toISOString().split('T')[0];
  }
}
