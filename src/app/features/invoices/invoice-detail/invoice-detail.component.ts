// invoice-detail.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, ActivatedRoute } from '@angular/router';
import { InvoicesService } from '../../../services/invoices/invoices.service';
import {
  InvoiceResponseDto,
  INVOICE_STATUS_LABELS,
  INVOICE_TYPE_LABELS,
  PAYMENT_METHOD_LABELS
} from '../../../interfaces/invoice.interfaces';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { ButtonConfig } from '../../../shared/components/buttonlib/interfaces/button.interface';
import { Edit, Trash2, Download, ArrowLeft, ChevronRight, CreditCard, FileText, TriangleAlert, User, LucideAngularModule } from 'lucide-angular';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { InvoiceFormComponent } from '../invoice-form/invoice-form.component';
import { toLocalDate } from '../../../shared/utils/date.util';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { INVOICE_STATUS_BADGE, PAYMENT_STATUS_BADGE } from '../../../shared/utils/status-badges';
import { PaymentsService } from '../../../services/payments/payments.service';
import { PaymentResponseDto, PAYMENT_STATUS_LABELS, PAYMENT_METHOD_LABELS as PAYMENT_DOC_METHOD_LABELS } from '../../../interfaces/payment.interfaces';

@Component({
  selector: 'app-invoice-detail',
  standalone: true,
  imports: [
    CommonModule,
    ButtonLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    InvoiceFormComponent
  ],
  templateUrl: './invoice-detail.component.html',
  styleUrl: './invoice-detail.component.scss'
})
export class InvoiceDetailComponent implements OnInit {
  readonly EditIcon = Edit;
  readonly Trash2Icon = Trash2;
  readonly DownloadIcon = Download;
  readonly ArrowLeftIcon = ArrowLeft;
  readonly ChevronIcon = ChevronRight;
  readonly PaymentIcon = CreditCard;
  readonly InvoiceIcon = FileText;
  readonly AlertIcon = TriangleAlert;
  readonly CustomerIcon = User;

  readonly statusBadge = INVOICE_STATUS_BADGE;
  readonly paymentStatusBadge = PAYMENT_STATUS_BADGE;
  readonly paymentStatusLabels = PAYMENT_STATUS_LABELS as Record<string, string>;
  readonly paymentMethodLabels = PAYMENT_DOC_METHOD_LABELS as Record<string, string>;

  /** Pagos registrados para esta factura */
  readonly payments = signal<PaymentResponseDto[]>([]);
  readonly paidAmount = computed(() =>
    this.payments().filter(p => p.status === 'COMPLETED').reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
  );
  readonly balance = computed(() => Math.max(0, (Number(this.invoice()?.total) || 0) - this.paidAmount()));

  /** Confirmación de eliminación y errores de acciones (sin alert/confirm del navegador) */
  readonly confirmingDelete = signal(false);
  readonly busy = signal(false);
  readonly actionError = signal<string | null>(null);

  invoice = signal<InvoiceResponseDto | null>(null);
  loading = signal<boolean>(false);
  error = signal<string | null>(null);

  // Botones
  readonly editButtonConfig: ButtonConfig = { variant: 'primary', icon: this.EditIcon, text: 'Editar' };
  readonly deleteButtonConfig: ButtonConfig = { variant: 'secondary', icon: this.Trash2Icon, text: 'Eliminar' };
  readonly downloadButtonConfig: ButtonConfig = { variant: 'secondary', icon: this.DownloadIcon, text: 'Descargar PDF' };

  constructor(
    private invoicesService: InvoicesService,
    private paymentsService: PaymentsService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.loadInvoice(id);
    }
  }

  loadInvoice(id: string): void {
    this.loading.set(true);
    this.error.set(null);

    this.invoicesService.getInvoiceById(id).subscribe({
      next: (response) => {
        this.invoice.set(response.data);
        this.loading.set(false);
        this.loadPayments(id);
      },
      error: (error) => {
        this.error.set('Error al cargar la factura');
        this.loading.set(false);
        console.error('Error loading invoice:', error);
      }
    });
  }

  goBack(): void {
    this.router.navigate(['/invoices']);
  }

  /** Panel lateral de edición */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  editInvoice(): void {
    if (this.invoice()) {
      this.formSidebar.visible = true;
    }
  }

  closeForm(): void {
    this.formSidebar.visible = false;
  }

  onFormSaved(id: string): void {
    this.closeForm();
    this.loadInvoice(id);
  }

  private loadPayments(invoiceId: string): void {
    this.paymentsService.getPaymentsByInvoice(invoiceId).subscribe({
      next: response => this.payments.set(response.data || []),
      error: () => this.payments.set([]),
    });
  }

  deleteInvoice(): void {
    if (this.invoice()) this.confirmingDelete.set(true);
  }

  confirmDelete(): void {
    const inv = this.invoice();
    if (!inv || this.busy()) return;
    this.busy.set(true);
    this.invoicesService.deleteInvoice(inv.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.router.navigate(['/invoices']);
      },
      error: (error) => {
        this.busy.set(false);
        this.confirmingDelete.set(false);
        this.actionError.set(apiErrorMessage(error, 'Error al eliminar la factura'));
      }
    });
  }

  downloadPDF(): void {
    const inv = this.invoice();
    if (!inv) return;

    this.invoicesService.downloadPDF(inv.id).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `factura-${inv.invoiceNumber}.pdf`;
        a.click();
        window.URL.revokeObjectURL(url);
      },
      error: (error) => this.actionError.set(apiErrorMessage(error, 'No se pudo descargar el PDF')),
    });
  }

  /** Abre el formulario de pago con esta factura ya elegida */
  registerPayment(): void {
    const inv = this.invoice();
    if (inv) this.router.navigate(['/payments'], { queryParams: { new: '1', invoiceId: inv.id, amount: this.balance() } });
  }

  openCustomer(): void {
    const id = this.invoice()?.customerId;
    if (id) this.router.navigate(['/customers', id]);
  }

  openPayment(payment: PaymentResponseDto): void {
    this.router.navigate(['/payments', payment.id]);
  }

  /** Se puede cobrar una factura emitida que no esté pagada ni anulada */
  canRegisterPayment(): boolean {
    const status = this.invoice()?.status;
    return !!status && ['sent', 'overdue'].includes(status) && this.balance() > 0;
  }

  // ===== UTILIDADES =====

  getStatusLabel(status: string): string {
    return INVOICE_STATUS_LABELS[status as keyof typeof INVOICE_STATUS_LABELS] || status;
  }

  getTypeLabel(type: string): string {
    return INVOICE_TYPE_LABELS[type as keyof typeof INVOICE_TYPE_LABELS] || type;
  }

  getPaymentMethodLabel(method?: string): string {
    if (!method) return '-';
    return PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHOD_LABELS] || method;
  }

  formatDate(date: Date | string): string {
    if (!date) return '-';
    const d = toLocalDate(date);
    return d.toLocaleDateString('es-CL', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  }

  formatCurrency(amount: number | string | null | undefined): string {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      minimumFractionDigits: 0
    }).format(Number(amount) || 0);
  }

  canEdit(): boolean {
    const inv = this.invoice();
    return inv ? ['draft', 'sent'].includes(inv.status) : false;
  }

  canDelete(): boolean {
    const inv = this.invoice();
    return inv ? inv.status === 'draft' : false;
  }
}
