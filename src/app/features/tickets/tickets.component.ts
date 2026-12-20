// tickets.component.ts
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';

import { TicketsService } from '../../services/tickets/tickets.service';
import {
  ITicket,
  TICKET_STATUS_LABELS,
  ticketPaymentMethodLabel
} from '../../interfaces/tickets/ticket.interface';
import { TicketStatus } from '../../interfaces/tickets/ticket-status.enum';

import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { Info, LucideAngularModule, Plus, Receipt, RefreshCw, TriangleAlert } from 'lucide-angular';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { toLocalDate } from '../../shared/utils/date.util';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { TICKET_STATUS_BADGE, escapeHtml, statusBadgeHtml } from '../../shared/utils/status-badges';

/** Cantidad de tickets que se traen (la tabla pagina en el cliente) */
const TICKETS_LIMIT = 100;

@Component({
  selector: 'app-tickets',
  standalone: true,
  imports: [
    CommonModule,
    CustomDataTableComponent,
    LucideAngularModule,
    ButtonLibComponent
  ],
  templateUrl: './tickets.component.html',
  styleUrl: './tickets.component.scss'
})
export class TicketsComponent implements OnInit {
  private ticketsService = inject(TicketsService);
  private router = inject(Router);

  readonly TicketIcon = Receipt;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly AlertIcon = TriangleAlert;
  readonly InfoIcon = Info;

  readonly limit = TICKETS_LIMIT;
  readonly tickets = signal<ITicket[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly hasMore = signal(false);

  /** Filtro por estado (en el cliente: los indicadores usan todos los tickets cargados) */
  readonly status = signal<TicketStatus | ''>('');
  readonly statusFilters: { value: TicketStatus | ''; label: string }[] = [
    { value: '', label: 'Todos' },
    { value: TicketStatus.ISSUED, label: 'Emitidos' },
    { value: TicketStatus.DRAFT, label: 'Borradores' },
    { value: TicketStatus.CANCELLED, label: 'Anulados' },
  ];

  readonly filteredTickets = computed(() => {
    const status = this.status();
    return status ? this.tickets().filter(t => t.status === status) : this.tickets();
  });

  /** Indicadores calculados sobre los tickets cargados */
  readonly kpis = computed(() => {
    const issued = this.tickets().filter(t => t.status === TicketStatus.ISSUED);
    const total = issued.reduce((sum, t) => sum + (Number(t.total) || 0), 0);
    const today = new Date().toDateString();
    const todayTickets = issued.filter(t => toLocalDate(t.issuedAt || t.issueDate).toDateString() === today);
    return {
      issuedCount: issued.length,
      issuedTotal: total,
      average: issued.length ? total / issued.length : 0,
      todayCount: todayTickets.length,
      todayTotal: todayTickets.reduce((sum, t) => sum + (Number(t.total) || 0), 0),
      cancelled: this.tickets().filter(t => t.status === TicketStatus.CANCELLED).length,
      converted: this.tickets().filter(t => !!t.convertedToInvoiceId).length,
    };
  });

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'ticketNumber',
      header: 'N° Ticket',
      width: '210px',
      customRender: (row: ITicket) =>
        `<span class="cell-title font-mono">${escapeHtml(row.ticketNumber)}</span>` +
        `<span class="cell-sub d-block">${this.formatDateTime(row.issuedAt || row.issueDate)}</span>`
    },
    {
      field: 'customerData',
      header: 'Cliente',
      customRender: (row: ITicket) =>
        `<span class="cell-title">${escapeHtml(row.customerData?.name || 'Consumidor final')}</span>` +
        `<span class="cell-sub d-block">${row.items?.length || 0} ${(row.items?.length || 0) === 1 ? 'ítem' : 'ítems'}</span>`
    },
    {
      field: 'paymentMethod',
      header: 'Medio de pago',
      width: '150px',
      customRender: (row: ITicket) => ticketPaymentMethodLabel(row.paymentMethod)
    },
    {
      field: 'total',
      header: 'Total',
      width: '130px',
      align: 'right',
      customRender: (row: ITicket) => `<span class="num">${this.formatCurrency(row.total)}</span>`
    },
    {
      field: 'status',
      header: 'Estado',
      width: '170px',
      customRender: (row: ITicket) =>
        statusBadgeHtml(TICKET_STATUS_LABELS[row.status] || row.status, TICKET_STATUS_BADGE[row.status]) +
        (row.convertedToInvoiceId ? ' ' + statusBadgeHtml('Boleta', 'primary') : '')
    },
    {
      field: 'actions',
      header: 'Acciones',
      width: '120px',
      align: 'center',
      actions: [
        {
          label: 'Ver',
          icon: 'eye',
          severity: 'info',
          tooltip: 'Ver ficha',
          command: (row: ITicket) => this.viewTicket(row)
        },
        {
          label: 'Imprimir',
          icon: 'receipt',
          severity: 'secondary',
          tooltip: 'Imprimir ticket',
          command: (row: ITicket) => this.printTicket(row),
          visible: (row: ITicket) => row.status === TicketStatus.ISSUED
        }
      ]
    }
  ]);

  readonly tableConfig = signal<TableConfig>({
    showPaginator: true,
    rows: 10,
    rowsPerPageOptions: [5, 10, 25, 50],
    responsive: true,
    dataKey: 'id',
    emptyMessage: 'No hay tickets con este filtro',
    tableStyleClass: 'table-hover'
  });

  ngOnInit(): void {
    this.loadTickets();
  }

  loadTickets(): void {
    this.loading.set(true);
    this.error.set(null);

    this.ticketsService.getTickets({
      limit: TICKETS_LIMIT,
      offset: 0,
      sortField: 'createdAt',
      sortDirection: 'DESC',
    }).subscribe({
      next: (response) => {
        this.tickets.set(response.data?.result || []);
        this.hasMore.set(!!response.data?.hasNext);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar los tickets'));
        this.loading.set(false);
      }
    });
  }

  setStatus(status: TicketStatus | ''): void {
    this.status.set(status);
  }

  /** Los tickets nacen de las ventas del punto de venta */
  newSale(): void {
    this.router.navigate(['/pos/sales/new']);
  }

  viewTicket(ticket: ITicket): void {
    this.router.navigate(['/tickets', ticket.id]);
  }

  printTicket(ticket: ITicket): void {
    this.router.navigate(['/tickets', ticket.id, 'print']);
  }

  // ===== UTILIDADES =====

  formatDateTime(date: Date | string | null | undefined): string {
    if (!date) return '—';
    return toLocalDate(date).toLocaleString('es-CL', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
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
