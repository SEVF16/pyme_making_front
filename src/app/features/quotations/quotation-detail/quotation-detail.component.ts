// quotation-detail.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { Observable } from 'rxjs';
import { QuotationsService } from '../../../services/quotations/quotations.service';
import {
  QuotationResponseDto,
  QuotationItemResponseDto,
  QUOTATION_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  canPerformAction
} from '../../../interfaces/quotation.interfaces';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import {
  ArrowLeft,
  Ban,
  ChevronRight,
  CircleCheck,
  CircleX,
  Edit,
  FileSignature,
  FileText,
  Send,
  Trash2,
  TriangleAlert,
  User,
  LucideAngularModule
} from 'lucide-angular';
import { toLocalDate } from '../../../shared/utils/date.util';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { QUOTATION_STATUS_BADGE } from '../../../shared/utils/status-badges';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { QuotationFormComponent } from '../quotation-form/quotation-form.component';

type QuotationAction = 'send' | 'accept' | 'reject' | 'convert' | 'cancel' | 'delete';

interface ActionDialog {
  title: string;
  message: string;
  confirmText: string;
  variant: 'primary' | 'danger';
  tone: 'primary' | 'warning' | 'danger';
  /** Pide un motivo opcional (rechazo / cancelación) */
  askReason?: boolean;
}

interface TimelineStep {
  title: string;
  date: Date | string | null;
  state: 'done' | 'success' | 'danger' | 'pending';
}

@Component({
  selector: 'app-quotation-detail',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    QuotationFormComponent
  ],
  templateUrl: './quotation-detail.component.html',
  styleUrl: './quotation-detail.component.scss'
})
export class QuotationDetailComponent implements OnInit {
  readonly ArrowLeftIcon = ArrowLeft;
  readonly QuotationIcon = FileSignature;
  readonly InvoiceIcon = FileText;
  readonly EditIcon = Edit;
  readonly TrashIcon = Trash2;
  readonly SendIcon = Send;
  readonly AcceptIcon = CircleCheck;
  readonly RejectIcon = CircleX;
  readonly CancelIcon = Ban;
  readonly AlertIcon = TriangleAlert;
  readonly CustomerIcon = User;
  readonly ChevronIcon = ChevronRight;

  readonly statusBadge = QUOTATION_STATUS_BADGE;

  quotation = signal<QuotationResponseDto | null>(null);
  loading = signal<boolean>(false);
  error = signal<string | null>(null);

  /** Diálogo de confirmación de acciones (reemplaza confirm/prompt/alert del navegador) */
  readonly pendingAction = signal<QuotationAction | null>(null);
  readonly busy = signal(false);
  readonly actionError = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  reason = '';

  readonly dialogs: Record<QuotationAction, ActionDialog> = {
    send: {
      title: '¿Enviar la cotización al cliente?',
      message: 'Pasa a estado Enviada y ya no se podrá editar. Luego podrás registrar si el cliente la acepta o la rechaza.',
      confirmText: 'Enviar', variant: 'primary', tone: 'primary'
    },
    accept: {
      title: '¿Registrar que el cliente aceptó?',
      message: 'La cotización queda Aceptada y lista para convertirse en factura.',
      confirmText: 'Marcar aceptada', variant: 'primary', tone: 'primary'
    },
    reject: {
      title: '¿Registrar que el cliente rechazó?',
      message: 'La cotización queda Rechazada. Puedes dejar el motivo para tu historial.',
      confirmText: 'Marcar rechazada', variant: 'danger', tone: 'warning', askReason: true
    },
    convert: {
      title: '¿Convertir en factura?',
      message: 'Se crea una factura en borrador con los mismos ítems y cliente. La cotización queda como Convertida.',
      confirmText: 'Convertir', variant: 'primary', tone: 'primary'
    },
    cancel: {
      title: '¿Cancelar la cotización?',
      message: 'Queda anulada y no admite más cambios ni acciones.',
      confirmText: 'Cancelar cotización', variant: 'danger', tone: 'warning', askReason: true
    },
    delete: {
      title: '¿Eliminar la cotización?',
      message: 'Es un borrador: se elimina junto con sus ítems. Esta acción no se puede deshacer.',
      confirmText: 'Eliminar', variant: 'danger', tone: 'danger'
    },
  };

  readonly dialog = computed(() => {
    const action = this.pendingAction();
    return action ? this.dialogs[action] : null;
  });

  /** Neto (subtotal - descuentos) */
  readonly net = computed(() => {
    const q = this.quotation();
    return q ? (Number(q.subtotal) || 0) - (Number(q.discountTotal) || 0) : 0;
  });

  /** Sigue abierta: aún depende de una respuesta del cliente */
  readonly isOpen = computed(() => ['DRAFT', 'SENT'].includes(this.quotation()?.status || ''));

  /** Hitos del documento */
  readonly timeline = computed<TimelineStep[]>(() => {
    const q = this.quotation();
    if (!q) return [];
    const steps: TimelineStep[] = [
      { title: 'Creada', date: q.createdAt || q.issueDate, state: 'done' },
      { title: 'Enviada al cliente', date: q.sentAt, state: q.sentAt ? 'done' : 'pending' },
    ];
    if (q.rejectedAt || q.status === 'REJECTED') {
      steps.push({ title: 'Rechazada', date: q.rejectedAt, state: 'danger' });
    } else {
      steps.push({ title: 'Aceptada', date: q.acceptedAt, state: q.acceptedAt ? 'success' : 'pending' });
      steps.push({ title: 'Convertida en factura', date: q.convertedAt, state: q.convertedAt ? 'success' : 'pending' });
    }
    if (q.status === 'CANCELLED') steps.push({ title: 'Cancelada', date: q.updatedAt, state: 'danger' });
    if (q.status === 'EXPIRED') steps.push({ title: 'Expirada', date: q.validUntil, state: 'danger' });
    return steps;
  });

  /** Panel lateral de edición */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  constructor(
    private quotationsService: QuotationsService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.loadQuotation(id);
    }
  }

  loadQuotation(id: string): void {
    this.loading.set(true);
    this.error.set(null);

    this.quotationsService.getQuotationById(id).subscribe({
      next: (response) => {
        this.quotation.set(response);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar la cotización'));
        this.loading.set(false);
      }
    });
  }

  goBack(): void {
    this.router.navigate(['/quotations']);
  }

  // ===== EDICIÓN =====

  editQuotation(): void {
    if (this.quotation()) {
      this.formSidebar.visible = true;
    }
  }

  closeForm(): void {
    this.formSidebar.visible = false;
  }

  onFormSaved(id: string): void {
    this.closeForm();
    this.loadQuotation(id);
  }

  // ===== ACCIONES DE FLUJO =====

  ask(action: QuotationAction): void {
    this.reason = '';
    this.actionError.set(null);
    this.notice.set(null);
    this.pendingAction.set(action);
  }

  closeDialog(): void {
    if (!this.busy()) this.pendingAction.set(null);
  }

  confirmAction(): void {
    const q = this.quotation();
    const action = this.pendingAction();
    if (!q || !action || this.busy()) return;

    const reason = this.reason.trim() || undefined;
    const calls: Record<QuotationAction, () => Observable<unknown>> = {
      send: () => this.quotationsService.sendQuotation(q.id),
      accept: () => this.quotationsService.acceptQuotation(q.id),
      reject: () => this.quotationsService.rejectQuotation(q.id, { reason }),
      convert: () => this.quotationsService.convertToInvoice(q.id),
      cancel: () => this.quotationsService.cancelQuotation(q.id, { reason }),
      delete: () => this.quotationsService.deleteQuotation(q.id),
    };

    this.busy.set(true);
    calls[action]().subscribe({
      next: () => {
        this.busy.set(false);
        this.pendingAction.set(null);
        if (action === 'delete') {
          this.router.navigate(['/quotations']);
          return;
        }
        if (action === 'convert') this.notice.set('Cotización convertida: se creó la factura en borrador.');
        this.loadQuotation(q.id);
      },
      error: (error) => {
        this.busy.set(false);
        this.pendingAction.set(null);
        this.actionError.set(apiErrorMessage(error, 'No se pudo completar la acción'));
      }
    });
  }

  openCustomer(): void {
    const id = this.quotation()?.customerId;
    if (id) this.router.navigate(['/customers', id]);
  }

  openInvoice(): void {
    const id = this.quotation()?.convertedToInvoiceId;
    if (id) this.router.navigate(['/invoices', id]);
  }

  // ===== UTILIDADES =====

  canPerformAction(action: string): boolean {
    const quot = this.quotation();
    if (!quot) return false;
    return canPerformAction(quot.status, action as any);
  }

  getStatusLabel(status: string): string {
    return QUOTATION_STATUS_LABELS[status as keyof typeof QUOTATION_STATUS_LABELS] || status;
  }

  getPaymentMethodLabel(method: string | null): string {
    if (!method) return '—';
    return PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHOD_LABELS] || method;
  }

  /** "Quedan N días" / "Vence hoy" / "Vencida" */
  getExpiryText(): string {
    const quot = this.quotation();
    if (!quot) return '—';
    if (quot.isExpired) return 'Vencida';
    const days = Number(quot.daysUntilExpiry);
    if (!Number.isFinite(days)) return '—';
    if (days === 0) return 'Vence hoy';
    return `Quedan ${days} ${days === 1 ? 'día' : 'días'}`;
  }

  itemDiscount(item: QuotationItemResponseDto): string {
    if (Number(item.discountPercentage) > 0) return `${Number(item.discountPercentage)}%`;
    if (Number(item.discountAmount) > 0) return '-' + this.formatCurrency(item.discountAmount);
    return '—';
  }

  formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    return toLocalDate(date).toLocaleDateString('es-CL', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  formatCurrency(amount: number | string | null | undefined, currency?: string): string {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: currency || this.quotation()?.currency || 'CLP',
      minimumFractionDigits: 0
    }).format(Number(amount) || 0);
  }
}
