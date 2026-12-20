// payment-detail.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { Observable } from 'rxjs';
import { PaymentsService } from '../../../services/payments/payments.service';
import { InvoicesService } from '../../../services/invoices/invoices.service';
import { PurchaseOrdersService } from '../../../services/purchase-orders/purchase-orders.service';
import { AuthService } from '../../../services/auth.service';
import {
  PaymentResponseDto,
  PAYMENT_STATUS_LABELS,
  PAYMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS
} from '../../../interfaces/payment.interfaces';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import {
  ArrowLeft,
  Ban,
  ChevronRight,
  CircleCheck,
  CreditCard,
  Edit,
  FileText,
  RotateCcw,
  ShoppingCart,
  Trash2,
  TriangleAlert,
  LucideAngularModule
} from 'lucide-angular';
import { toLocalDate } from '../../../shared/utils/date.util';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { PAYMENT_STATUS_BADGE } from '../../../shared/utils/status-badges';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { PaymentFormComponent } from '../payment-form/payment-form.component';

type PaymentAction = 'process' | 'cancel' | 'refund' | 'fail' | 'delete';

interface ActionDialog {
  title: string;
  message: string;
  confirmText: string;
  variant: 'primary' | 'danger';
  tone: 'primary' | 'warning' | 'danger';
  askReason?: boolean;
}

/** Documento vinculado al pago (factura u orden de compra) */
interface LinkedDocument {
  kind: 'invoice' | 'purchase-order';
  id: string;
  number: string | null;
  detail: string | null;
}

@Component({
  selector: 'app-payment-detail',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    PaymentFormComponent
  ],
  templateUrl: './payment-detail.component.html',
  styleUrl: './payment-detail.component.scss'
})
export class PaymentDetailComponent implements OnInit {
  readonly ArrowLeftIcon = ArrowLeft;
  readonly PaymentIcon = CreditCard;
  readonly EditIcon = Edit;
  readonly TrashIcon = Trash2;
  readonly ProcessIcon = CircleCheck;
  readonly CancelIcon = Ban;
  readonly RefundIcon = RotateCcw;
  readonly AlertIcon = TriangleAlert;
  readonly ChevronIcon = ChevronRight;
  readonly InvoiceIcon = FileText;
  readonly PurchaseIcon = ShoppingCart;

  readonly statusBadge = PAYMENT_STATUS_BADGE;

  payment = signal<PaymentResponseDto | null>(null);
  loading = signal<boolean>(false);
  error = signal<string | null>(null);
  readonly linkedDocument = signal<LinkedDocument | null>(null);

  /** Diálogo de confirmación de acciones (reemplaza confirm/prompt/alert del navegador) */
  readonly pendingAction = signal<PaymentAction | null>(null);
  readonly busy = signal(false);
  readonly actionError = signal<string | null>(null);
  reason = '';

  readonly dialogs: Record<PaymentAction, ActionDialog> = {
    process: {
      title: '¿Confirmar el pago?',
      message: 'Queda como Completado. Si está asociado a una factura, se actualiza su estado de pago.',
      confirmText: 'Confirmar pago', variant: 'primary', tone: 'primary'
    },
    fail: {
      title: '¿Marcar el pago como fallido?',
      message: 'Úsalo cuando el pago fue rechazado por el banco o no llegó. Podrás eliminarlo después.',
      confirmText: 'Marcar fallido', variant: 'danger', tone: 'warning', askReason: true
    },
    cancel: {
      title: '¿Cancelar el pago?',
      message: 'Queda anulado y no admite más cambios.',
      confirmText: 'Cancelar pago', variant: 'danger', tone: 'warning', askReason: true
    },
    refund: {
      title: '¿Reembolsar el pago?',
      message: 'El pago queda como Reembolsado. Registra el motivo para tu historial.',
      confirmText: 'Reembolsar', variant: 'danger', tone: 'warning', askReason: true
    },
    delete: {
      title: '¿Eliminar el pago?',
      message: 'Se elimina el registro. Esta acción no se puede deshacer.',
      confirmText: 'Eliminar', variant: 'danger', tone: 'danger'
    },
  };

  readonly dialog = computed(() => {
    const action = this.pendingAction();
    return action ? this.dialogs[action] : null;
  });

  readonly isInbound = computed(() => this.payment()?.type === 'INBOUND');

  /** Reglas de la API por estado */
  readonly can = computed(() => {
    const status = this.payment()?.status;
    return {
      edit: status === 'PENDING',
      process: status === 'PENDING' || status === 'PROCESSING',
      fail: status === 'PENDING' || status === 'PROCESSING',
      cancel: status === 'PENDING' || status === 'PROCESSING' || status === 'FAILED',
      refund: status === 'COMPLETED',
      delete: status === 'PENDING' || status === 'PROCESSING' || status === 'FAILED',
    };
  });

  /** Panel lateral de edición */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  constructor(
    private paymentsService: PaymentsService,
    private invoicesService: InvoicesService,
    private purchaseOrdersService: PurchaseOrdersService,
    private authService: AuthService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.loadPayment(id);
    }
  }

  loadPayment(id: string): void {
    this.loading.set(true);
    this.error.set(null);

    this.paymentsService.getPaymentById(id).subscribe({
      next: (response) => {
        this.payment.set(response.data);
        this.loading.set(false);
        this.loadLinkedDocument(response.data);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar el pago'));
        this.loading.set(false);
      }
    });
  }

  /** Número y contraparte del documento vinculado (si no carga, queda el enlace igual) */
  private loadLinkedDocument(payment: PaymentResponseDto): void {
    if (payment.invoiceId) {
      const id = payment.invoiceId;
      this.linkedDocument.set({ kind: 'invoice', id, number: null, detail: null });
      this.invoicesService.getInvoiceById(id).subscribe({
        next: response => this.linkedDocument.set({
          kind: 'invoice', id,
          number: response.data?.invoiceNumber || null,
          detail: response.data ? `${response.data.customerData?.name || 'Consumidor final'} · ${this.formatCurrency(response.data.total)}` : null,
        }),
        error: () => undefined,
      });
    } else if (payment.purchaseOrderId) {
      const id = payment.purchaseOrderId;
      this.linkedDocument.set({ kind: 'purchase-order', id, number: null, detail: null });
      this.purchaseOrdersService.getPurchaseOrderById(id).subscribe({
        next: response => this.linkedDocument.set({
          kind: 'purchase-order', id,
          number: response.data?.orderNumber || null,
          detail: response.data ? `Total ${this.formatCurrency(response.data.total)}` : null,
        }),
        error: () => undefined,
      });
    } else {
      this.linkedDocument.set(null);
    }
  }

  goBack(): void {
    this.router.navigate(['/payments']);
  }

  openDocument(): void {
    const doc = this.linkedDocument();
    if (!doc) return;
    this.router.navigate([doc.kind === 'invoice' ? '/invoices' : '/purchase-orders', doc.id]);
  }

  // ===== EDICIÓN =====

  editPayment(): void {
    if (this.payment()) {
      this.formSidebar.visible = true;
    }
  }

  closeForm(): void {
    this.formSidebar.visible = false;
  }

  onFormSaved(id: string): void {
    this.closeForm();
    this.loadPayment(id);
  }

  // ===== ACCIONES DE FLUJO =====

  ask(action: PaymentAction): void {
    this.reason = '';
    this.actionError.set(null);
    this.pendingAction.set(action);
  }

  closeDialog(): void {
    if (!this.busy()) this.pendingAction.set(null);
  }

  confirmAction(): void {
    const p = this.payment();
    const action = this.pendingAction();
    if (!p || !action || this.busy()) return;

    const reason = this.reason.trim() || undefined;
    const user = this.authService.currentUser;
    const processedBy = user ? (this.authService.getUserDisplayName(user) || user.email) : undefined;

    const calls: Record<PaymentAction, () => Observable<unknown>> = {
      process: () => this.paymentsService.processPayment(p.id, { processedBy }),
      fail: () => this.paymentsService.markPaymentAsFailed(p.id, { reason }),
      cancel: () => this.paymentsService.cancelPayment(p.id, { reason }),
      refund: () => this.paymentsService.refundPayment(p.id, { reason, processedBy }),
      delete: () => this.paymentsService.deletePayment(p.id),
    };

    this.busy.set(true);
    calls[action]().subscribe({
      next: () => {
        this.busy.set(false);
        this.pendingAction.set(null);
        if (action === 'delete') {
          this.router.navigate(['/payments']);
          return;
        }
        this.loadPayment(p.id);
      },
      error: (error) => {
        this.busy.set(false);
        this.pendingAction.set(null);
        this.actionError.set(apiErrorMessage(error, 'No se pudo completar la acción'));
      }
    });
  }

  // ===== UTILIDADES =====

  getStatusLabel(status: string): string {
    return PAYMENT_STATUS_LABELS[status as keyof typeof PAYMENT_STATUS_LABELS] || status;
  }

  getTypeLabel(type: string): string {
    return PAYMENT_TYPE_LABELS[type as keyof typeof PAYMENT_TYPE_LABELS] || type;
  }

  getMethodLabel(method: string): string {
    return PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHOD_LABELS] || method;
  }

  formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    return toLocalDate(date).toLocaleDateString('es-CL', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  formatDateTime(date: Date | string | null | undefined): string {
    if (!date) return '—';
    return toLocalDate(date).toLocaleString('es-CL', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  formatCurrency(amount: number | string | null | undefined, currency?: string): string {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: currency || this.payment()?.currency || 'CLP',
      minimumFractionDigits: 0
    }).format(Number(amount) || 0);
  }
}
