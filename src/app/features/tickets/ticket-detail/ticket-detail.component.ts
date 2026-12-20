// ticket-detail.component.ts
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TicketsService } from '../../../services/tickets/tickets.service';
import {
  ITicket,
  ITicketItem,
  TICKET_STATUS_LABELS,
  ticketPaymentMethodLabel
} from '../../../interfaces/tickets/ticket.interface';
import { TicketStatus } from '../../../interfaces/tickets/ticket-status.enum';
import {
  LucideAngularModule,
  ArrowLeft,
  Ban,
  ChevronRight,
  FileText,
  Info,
  Printer,
  Receipt,
  ShoppingCart,
  TriangleAlert,
  User
} from 'lucide-angular';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { toLocalDate } from '../../../shared/utils/date.util';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { TICKET_STATUS_BADGE } from '../../../shared/utils/status-badges';

type TicketAction = 'cancel' | 'convert';

interface TimelineStep {
  title: string;
  date: Date | string | null;
  state: 'done' | 'success' | 'danger' | 'pending';
}

@Component({
  selector: 'app-ticket-detail',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LucideAngularModule,
    ButtonLibComponent
  ],
  templateUrl: './ticket-detail.component.html',
  styleUrl: './ticket-detail.component.scss'
})
export class TicketDetailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private ticketsService = inject(TicketsService);

  readonly ArrowLeftIcon = ArrowLeft;
  readonly TicketIcon = Receipt;
  readonly PrinterIcon = Printer;
  readonly CancelIcon = Ban;
  readonly BoletaIcon = FileText;
  readonly AlertIcon = TriangleAlert;
  readonly InfoIcon = Info;
  readonly ChevronIcon = ChevronRight;
  readonly CustomerIcon = User;
  readonly SaleIcon = ShoppingCart;

  readonly statusBadge = TICKET_STATUS_BADGE;

  readonly ticket = signal<ITicket | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  /** Diálogo de confirmación (reemplaza confirm/prompt del navegador) */
  readonly pendingAction = signal<TicketAction | null>(null);
  readonly busy = signal(false);
  readonly actionError = signal<string | null>(null);
  reason = '';

  readonly canCancel = computed(() => {
    const t = this.ticket();
    return !!t && t.status === TicketStatus.ISSUED && !t.convertedToInvoiceId;
  });

  readonly canConvert = computed(() => {
    const t = this.ticket();
    return !!t && t.status === TicketStatus.ISSUED && !t.convertedToInvoiceId;
  });

  /** Neto (subtotal - descuentos) */
  readonly net = computed(() => {
    const t = this.ticket();
    return t ? (Number(t.subtotal) || 0) - (Number(t.discountTotal) || 0) : 0;
  });

  readonly unitCount = computed(() =>
    (this.ticket()?.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0)
  );

  readonly timeline = computed<TimelineStep[]>(() => {
    const t = this.ticket();
    if (!t) return [];
    const steps: TimelineStep[] = [
      { title: 'Creado', date: t.createdAt, state: 'done' },
      { title: 'Emitido', date: t.issuedAt, state: t.issuedAt ? 'done' : 'pending' },
    ];
    if (t.status === TicketStatus.CANCELLED || t.cancelledAt) {
      steps.push({ title: 'Anulado', date: t.cancelledAt, state: 'danger' });
    } else {
      steps.push({ title: 'Convertido en boleta', date: t.convertedAt, state: t.convertedToInvoiceId ? 'success' : 'pending' });
    }
    return steps;
  });

  ngOnInit(): void {
    this.route.params.subscribe(params => {
      const ticketId = params['id'];
      if (ticketId) {
        this.loadTicket(ticketId);
      }
    });
  }

  loadTicket(id: string): void {
    this.loading.set(true);
    this.error.set(null);

    this.ticketsService.getTicketById(id).subscribe({
      next: (response) => {
        this.ticket.set(response.data);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'No se pudo cargar el ticket'));
        this.loading.set(false);
      }
    });
  }

  goBack(): void {
    this.router.navigate(['/tickets']);
  }

  printTicket(): void {
    const t = this.ticket();
    if (t) this.router.navigate(['/tickets', t.id, 'print']);
  }

  openCustomer(): void {
    const id = this.ticket()?.customerId;
    if (id) this.router.navigate(['/customers', id]);
  }

  openBoleta(): void {
    const id = this.ticket()?.convertedToInvoiceId;
    if (id) this.router.navigate(['/invoices', id]);
  }

  openSale(): void {
    const id = this.ticket()?.posSaleId;
    if (id) this.router.navigate(['/pos/sales', id]);
  }

  // ===== ACCIONES =====

  ask(action: TicketAction): void {
    this.reason = '';
    this.actionError.set(null);
    this.pendingAction.set(action);
  }

  closeDialog(): void {
    if (!this.busy()) this.pendingAction.set(null);
  }

  confirmAction(): void {
    const t = this.ticket();
    const action = this.pendingAction();
    if (!t || !action || this.busy()) return;

    this.busy.set(true);
    if (action === 'cancel') {
      this.ticketsService.cancelTicket(t.id, this.reason.trim() || undefined).subscribe({
        next: () => {
          this.busy.set(false);
          this.pendingAction.set(null);
          this.loadTicket(t.id);
        },
        error: (error) => this.failAction(error, 'Error al anular el ticket'),
      });
    } else {
      this.ticketsService.convertToBoleta(t.id).subscribe({
        next: (response) => {
          this.busy.set(false);
          this.pendingAction.set(null);
          const invoiceId = response.data?.invoice?.id;
          if (invoiceId) {
            this.router.navigate(['/invoices', invoiceId]);
          } else {
            this.loadTicket(t.id);
          }
        },
        error: (error) => this.failAction(error, 'Error al convertir el ticket en boleta'),
      });
    }
  }

  private failAction(error: unknown, fallback: string): void {
    this.busy.set(false);
    this.pendingAction.set(null);
    this.actionError.set(apiErrorMessage(error, fallback));
  }

  // ===== UTILIDADES =====

  getStatusLabel(status: string): string {
    return TICKET_STATUS_LABELS[status] || status;
  }

  paymentMethodLabel(method: string | null | undefined): string {
    return ticketPaymentMethodLabel(method);
  }

  itemDiscount(item: ITicketItem): string {
    if (Number(item.discountPercentage) > 0) return `${Number(item.discountPercentage)}%`;
    if (Number(item.discountAmount) > 0) return '-' + this.formatCurrency(item.discountAmount);
    return '—';
  }

  formatDateTime(date: Date | string | null | undefined): string {
    if (!date) return '—';
    return toLocalDate(date).toLocaleString('es-CL', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  formatCurrency(amount: number | string | null | undefined): string {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      minimumFractionDigits: 0
    }).format(Number(amount) || 0);
  }
}
