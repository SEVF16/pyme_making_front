// payment-form.component.ts
import { Component, EventEmitter, Input, OnInit, Output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { PaymentsService } from '../../../services/payments/payments.service';
import { InvoicesService } from '../../../services/invoices/invoices.service';
import { PurchaseOrdersService } from '../../../services/purchase-orders/purchase-orders.service';
import { compactPayload } from '../../../shared/utils/form-payload.util';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import {
  CreatePaymentDto,
  PAYMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS
} from '../../../interfaces/payment.interfaces';
import { InputComponent } from '../../../shared/components/input/input.component';
import { SelectLibComponent, Option } from '../../../shared/components/select-lib/select-lib.component';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { ButtonConfig } from '../../../shared/components/buttonlib/interfaces/button.interface';
import { Save, X, LucideAngularModule } from 'lucide-angular';

@Component({
  selector: 'app-payment-form',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    InputComponent,
    SelectLibComponent,
    ButtonLibComponent,
    LucideAngularModule
  ],
  templateUrl: './payment-form.component.html',
  styleUrl: './payment-form.component.scss'
})
export class PaymentFormComponent implements OnInit {
  readonly SaveIcon = Save;
  readonly XIcon = X;

  paymentForm!: FormGroup;
  loading = signal<boolean>(false);
  error = signal<string | null>(null);
  isEditMode = false;
  paymentId: string | null = null;

  /** Panel lateral: id del pago a editar (null = nuevo) */
  @Input() recordId: string | null = null;
  /** Factura preseleccionada al registrar un cobro desde su ficha */
  @Input() presetInvoiceId: string | null = null;
  /** Orden de compra preseleccionada al registrar un pago a proveedor desde su ficha */
  @Input() presetPurchaseOrderId: string | null = null;
  /** Monto sugerido (saldo pendiente del documento) */
  @Input() presetAmount: number | null = null;
  /** Se guardó: entrega el id del pago */
  @Output() saved = new EventEmitter<string>();
  @Output() cancelled = new EventEmitter<void>();

  /** Documento al que se asocia el pago (la API exige uno) */
  invoiceOptions = signal<Option[]>([]);
  purchaseOrderOptions = signal<Option[]>([]);
  private documentTotals = new Map<string, number>();

  // Options para selects
  typeOptions: Option[] = Object.entries(PAYMENT_TYPE_LABELS).map(([value, label]) => ({
    label,
    value
  }));

  methodOptions: Option[] = Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({
    label,
    value
  }));

  saveButtonConfig: ButtonConfig = {
    variant: 'primary',
    size: 'md',
    icon: this.SaveIcon,
    text: 'Guardar Pago',
    iconPosition: 'left'
  };

  cancelButtonConfig: ButtonConfig = {
    variant: 'outline',
    size: 'md',
    icon: this.XIcon,
    text: 'Cancelar',
    iconPosition: 'left'
  };

  constructor(
    private fb: FormBuilder,
    private paymentsService: PaymentsService,
    private invoicesService: InvoicesService,
    private purchaseOrdersService: PurchaseOrdersService,
  ) {}

  ngOnInit(): void {
    this.createForm();
    if (!this.recordId && this.presetInvoiceId) {
      this.paymentForm.patchValue({
        type: 'INBOUND',
        invoiceId: this.presetInvoiceId,
        amount: Number(this.presetAmount) > 0 ? Number(this.presetAmount) : 0,
      });
    } else if (!this.recordId && this.presetPurchaseOrderId) {
      this.paymentForm.patchValue({
        type: 'OUTBOUND',
        purchaseOrderId: this.presetPurchaseOrderId,
        amount: Number(this.presetAmount) > 0 ? Number(this.presetAmount) : 0,
      });
    }
    this.loadDocuments();
    this.checkEditMode();

    // Al elegir el documento, el monto sugerido es su total
    this.paymentForm.get('invoiceId')?.valueChanges.subscribe(id => this.suggestAmount(id));
    this.paymentForm.get('purchaseOrderId')?.valueChanges.subscribe(id => this.suggestAmount(id));
  }

  get isInbound(): boolean {
    return this.paymentForm.get('type')?.value !== 'OUTBOUND';
  }

  private loadDocuments(): void {
    const money = (n: number) => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(n) || 0);

    this.invoicesService.getInvoices({ limit: 100 }).subscribe({
      next: response => {
        const invoices = (response.data?.result || []).filter(i => !['cancelled', 'paid', 'refunded'].includes(i.status));
        invoices.forEach(i => this.documentTotals.set(i.id, Number(i.total) || 0));
        this.invoiceOptions.set(invoices.map(i => ({
          value: i.id,
          label: `${i.invoiceNumber} · ${i.customerData?.name || 'Sin cliente'} · ${money(i.total)}`,
        })));
        this.suggestAmount(this.paymentForm.get('invoiceId')?.value);
      },
      error: () => this.invoiceOptions.set([]),
    });

    this.purchaseOrdersService.getPurchaseOrders({ limit: 100 } as any).subscribe({
      next: response => {
        const orders = (response.data || []).filter(o => !['CANCELLED', 'REJECTED', 'DRAFT'].includes(String(o.status).toUpperCase()));
        orders.forEach(o => this.documentTotals.set(o.id, Number(o.total) || 0));
        this.purchaseOrderOptions.set(orders.map(o => ({
          value: o.id,
          label: `${o.orderNumber} · ${money(o.total)}`,
        })));
      },
      error: () => this.purchaseOrderOptions.set([]),
    });
  }

  private suggestAmount(documentId: string | null): void {
    if (!documentId || this.isEditMode) return;
    const total = this.documentTotals.get(documentId);
    const amount = this.paymentForm.get('amount');
    if (total && amount && !(Number(amount.value) > 0)) {
      amount.setValue(total);
    }
  }

  createForm(): void {
    const companyId = localStorage.getItem('tenant_id') || '';
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    this.paymentForm = this.fb.group({
      companyId: [companyId, Validators.required],
      type: ['INBOUND', Validators.required],
      paymentMethod: ['BANK_TRANSFER', Validators.required],
      amount: [0, [Validators.required, Validators.min(0.01)]],
      currency: ['CLP'],
      exchangeRate: [1, Validators.min(0)],
      paymentDate: [today, Validators.required],
      invoiceId: [''],
      purchaseOrderId: [''],
      transactionReference: [''],
      notes: ['']
    });
  }

  checkEditMode(): void {
    const id = this.recordId;
    if (id) {
      this.isEditMode = true;
      this.paymentId = id;
      this.loadPayment(id);
    }
  }

  loadPayment(id: string): void {
    this.loading.set(true);
    this.paymentsService.getPaymentById(id).subscribe({
      next: (response) => {
        const payment = response.data;
        this.paymentForm.patchValue({
          type: payment.type,
          paymentMethod: payment.paymentMethod,
          amount: payment.amount,
          currency: payment.currency,
          exchangeRate: payment.exchangeRate,
          paymentDate: this.formatDateForInput(payment.paymentDate),
          invoiceId: payment.invoiceId,
          purchaseOrderId: payment.purchaseOrderId,
          transactionReference: payment.transactionReference,
          notes: payment.notes
        });
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set('Error al cargar el pago');
        this.loading.set(false);
      }
    });
  }

  onSubmit(): void {
    if (this.paymentForm.invalid) {
      this.paymentForm.markAllAsTouched();
      this.error.set('Por favor complete todos los campos requeridos');
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    // Solo el documento que corresponde al tipo de pago
    const value = { ...this.paymentForm.value };
    if (value.type === 'OUTBOUND') {
      value.invoiceId = '';
    } else {
      value.purchaseOrderId = '';
    }
    if (!value.invoiceId && !value.purchaseOrderId) {
      this.error.set(value.type === 'OUTBOUND'
        ? 'Selecciona la orden de compra que se está pagando'
        : 'Selecciona la factura que se está cobrando');
      this.loading.set(false);
      return;
    }
    // Sin campos vacíos: la API rechaza '' en invoiceId/purchaseOrderId (UUID)
    const paymentData: CreatePaymentDto = compactPayload(value);

    if (this.isEditMode && this.paymentId) {
      this.paymentsService.updatePayment(this.paymentId, paymentData).subscribe({
        next: (response) => {
          this.loading.set(false);
          this.saved.emit(response.data.id);
        },
        error: (error) => {
          this.error.set(apiErrorMessage(error, 'Error al actualizar pago'));
          this.loading.set(false);
        }
      });
    } else {
      this.paymentsService.createPayment(paymentData).subscribe({
        next: (response) => {
          this.loading.set(false);
          this.saved.emit(response.data.id);
        },
        error: (error) => {
          this.error.set(apiErrorMessage(error, 'Error al crear pago'));
          this.loading.set(false);
        }
      });
    }
  }

  cancel(): void {
    this.cancelled.emit();
  }

  formatDateForInput(date: Date | string): string {
    if (!date) return '';
    if (typeof date === 'string') return date.slice(0, 10);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
}
