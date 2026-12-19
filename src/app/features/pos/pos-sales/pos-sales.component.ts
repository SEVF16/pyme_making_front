import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { DropdownModule } from 'primeng/dropdown';
import { TooltipModule } from 'primeng/tooltip';
import {
  ChevronLeft, ChevronRight, CircleCheck, Clock, LucideAngularModule, Plus, Receipt, RefreshCw, Store, TriangleAlert, Wallet
} from 'lucide-angular';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';

import { POSSalesService } from '../../../services/pos/pos-sales.service';
import {
  POSPaymentMethod,
  POSSaleResponseDto,
  POSSaleStatus,
  POS_PAYMENT_METHOD_LABELS,
  POS_SALE_STATUS_LABELS,
} from '../../../interfaces/pos.interfaces';
import { CustomDataTableComponent } from '../../../shared/components/data-table/custom-data-table.component';
import { TableColumn, TableConfig } from '../../../shared/components/data-table/models/data-table.models';

type StatusFilter = 'ALL' | POSSaleStatus;

interface SalesStats {
  totalSales: number;
  completedSales: number;
  cancelledSales: number;
  refundedSales: number;
  totalRevenue: number;
  averageTicket: number;
}

const clp = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });

/** Clase de badge por estado (el texto siempre acompaña al color) */
const STATUS_BADGE: Record<POSSaleStatus, string> = {
  [POSSaleStatus.OPEN]: 'info',
  [POSSaleStatus.AWAITING_INVOICE]: 'warning',
  [POSSaleStatus.AWAITING_SII_CONFIRMATION]: 'warning',
  [POSSaleStatus.COMPLETED]: 'success',
  [POSSaleStatus.CANCELLED]: 'neutral',
  [POSSaleStatus.REFUNDED]: 'danger',
};

@Component({
  selector: 'app-pos-sales',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ToastModule, DropdownModule, TooltipModule, LucideAngularModule, CustomDataTableComponent],
  templateUrl: './pos-sales.component.html',
  styleUrl: './pos-sales.component.scss',
  providers: [MessageService],
})
export class POSSalesComponent implements OnInit {
  readonly StoreIcon = Store;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly RevenueIcon = Wallet;
  readonly SalesIcon = Receipt;
  readonly TicketIcon = CircleCheck;
  readonly PendingIcon = Clock;
  readonly AlertIcon = TriangleAlert;
  readonly PrevIcon = ChevronLeft;
  readonly NextIcon = ChevronRight;

  readonly pageSize = 20;

  readonly sales = signal<POSSaleResponseDto[]>([]);
  readonly stats = signal<SalesStats | null>(null);
  readonly pendingCount = signal(0);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly page = signal(1);
  readonly hasNext = signal(false);
  readonly finalizingId = signal<string | null>(null);

  // Filtros
  status: StatusFilter = 'ALL';
  paymentMethod: POSPaymentMethod | 'ALL' = 'ALL';
  startDate = '';
  endDate = '';
  /** Filtro por sesión de caja (desde Sesiones de caja → Ver ventas) */
  readonly sessionId = signal<string | null>(null);
  readonly sessionLabel = signal<string | null>(null);

  readonly statusOptions = [
    { value: 'ALL', label: 'Todos los estados' },
    ...Object.values(POSSaleStatus).map(s => ({ value: s, label: POS_SALE_STATUS_LABELS[s] })),
  ];

  readonly paymentOptions = [
    { value: 'ALL', label: 'Todos los medios' },
    ...Object.values(POSPaymentMethod).map(m => ({ value: m, label: POS_PAYMENT_METHOD_LABELS[m] })),
  ];

  readonly columns: TableColumn[] = [
    {
      field: 'saleNumber',
      header: 'Venta',
      template: 'nameWithSubtitle',
      subtitle: 'dateLabel',
    },
    {
      field: 'statusHtml',
      header: 'Estado',
      customRender: (row) => row.statusHtml,
    },
    { field: 'paymentLabel', header: 'Medio de pago' },
    { field: 'unitsLabel', header: 'Ítems' },
    { field: 'cashierName', header: 'Cajero' },
    { field: 'totalLabel', header: 'Total', align: 'right' },
    {
      field: 'actions',
      header: '',
      width: '110px',
      align: 'center',
      actions: [
        {
          label: 'Finalizar',
          icon: 'check',
          severity: 'success',
          tooltip: 'Finalizar venta pendiente',
          visible: (row) => row.status === POSSaleStatus.AWAITING_INVOICE,
          disabled: (row) => this.finalizingId() === row.id,
          command: (row) => this.finalize(row),
        },
        {
          label: 'Ver',
          icon: 'eye',
          severity: 'primary',
          tooltip: 'Ver detalle',
          command: (row) => this.router.navigate(['/pos/sales', row.id]),
        },
      ],
    },
  ];

  readonly tableConfig: TableConfig = {
    showPaginator: false,
    dataKey: 'id',
    emptyMessage: 'No hay ventas con estos filtros',
  };

  /** Filas listas para la tabla */
  readonly rows = computed(() =>
    this.sales().map(s => ({
      ...s,
      dateLabel: this.formatDate(s.completedAt || s.saleDate),
      statusHtml: `<span class="badge with-dot ${STATUS_BADGE[s.status] || 'neutral'}">${POS_SALE_STATUS_LABELS[s.status] || s.status}</span>`,
      paymentLabel: POS_PAYMENT_METHOD_LABELS[s.paymentMethod] || s.paymentMethod,
      unitsLabel: s.items?.length
        ? `${s.totalUnits ?? s.items.reduce((u, i) => u + Number(i.quantity || 0), 0)} u. · ${s.items.length} línea${s.items.length === 1 ? '' : 's'}`
        : '—',
      cashierName: s.cashierName || '—',
      totalLabel: clp.format(Number(s.total) || 0),
    }))
  );

  constructor(
    private salesService: POSSalesService,
    private messageService: MessageService,
    readonly router: Router,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    this.sessionId.set(params.get('sessionId'));
    this.sessionLabel.set(params.get('session'));
    this.load();
  }

  clearSession(): void {
    this.sessionId.set(null);
    this.sessionLabel.set(null);
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    this.load(1);
  }

  load(page: number = this.page()): void {
    this.loading.set(true);
    this.error.set(null);

    const query: any = { page, limit: this.pageSize };
    if (this.status !== 'ALL') query.status = this.status;
    if (this.paymentMethod !== 'ALL') query.paymentMethod = this.paymentMethod;
    if (this.startDate) query.startDate = this.startDate;
    if (this.endDate) query.endDate = this.endDate;
    if (this.sessionId()) query.sessionId = this.sessionId();

    forkJoin({
      list: this.salesService.list(query),
      stats: this.salesService.getSalesStats(this.startDate || undefined, this.endDate || undefined).pipe(catchError(() => of(null))),
      pending: this.salesService.list({ page: 1, limit: 100, status: POSSaleStatus.AWAITING_INVOICE } as any).pipe(catchError(() => of(null))),
    })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ list, stats, pending }) => {
          this.sales.set(list.data || []);
          this.page.set(page);
          this.hasNext.set(list.pagination?.totalPages > page);
          this.stats.set(stats ? this.normalizeStats(stats) : null);
          this.pendingCount.set(pending?.data?.length ?? 0);
        },
        error: err => {
          this.error.set(err?.status === 0 ? 'No se pudo conectar con el servidor.' : 'No se pudieron cargar las ventas.');
        },
      });
  }

  applyFilters(): void {
    this.load(1);
  }

  clearFilters(): void {
    this.status = 'ALL';
    this.paymentMethod = 'ALL';
    this.startDate = '';
    this.endDate = '';
    if (this.sessionId()) {
      this.clearSession();
      return;
    }
    this.load(1);
  }

  get filtersActive(): boolean {
    return this.status !== 'ALL' || this.paymentMethod !== 'ALL' || !!this.startDate || !!this.endDate || !!this.sessionId();
  }

  showPending(): void {
    this.status = POSSaleStatus.AWAITING_INVOICE;
    this.load(1);
  }

  prevPage(): void {
    if (this.page() > 1) this.load(this.page() - 1);
  }

  nextPage(): void {
    if (this.hasNext()) this.load(this.page() + 1);
  }

  /** Finaliza una venta que quedó pendiente de documento */
  finalize(row: POSSaleResponseDto): void {
    if (this.finalizingId()) return;
    this.finalizingId.set(row.id);

    this.salesService.retryCompletion(row.id)
      .pipe(finalize(() => this.finalizingId.set(null)))
      .subscribe({
        next: sale => {
          const done = sale.status === POSSaleStatus.COMPLETED;
          this.messageService.add({
            severity: done ? 'success' : 'info',
            summary: done ? `Venta ${sale.saleNumber} completada` : `Venta ${sale.saleNumber} en proceso`,
            detail: done ? 'Se descontó el stock y la venta quedó cerrada.' : 'El documento se está generando; actualiza en unos segundos.',
            life: 4000,
          });
          this.load();
        },
        error: err => {
          const m = err?.error?.message;
          this.messageService.add({
            severity: 'error',
            summary: 'No se pudo finalizar',
            detail: (typeof m === 'string' && m) || 'Intenta nuevamente desde el detalle de la venta.',
            life: 6000,
          });
        },
      });
  }

  money(value: number | null | undefined): string {
    return clp.format(Number(value) || 0);
  }

  private formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    return new Date(date).toLocaleString('es-CL', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  /** El backend devuelve totalRevenue y números como texto */
  private normalizeStats(raw: any): SalesStats {
    return {
      totalSales: Number(raw?.totalSales) || 0,
      completedSales: Number(raw?.completedSales) || 0,
      cancelledSales: Number(raw?.cancelledSales) || 0,
      refundedSales: Number(raw?.refundedSales) || 0,
      totalRevenue: Number(raw?.totalRevenue ?? raw?.totalAmount) || 0,
      averageTicket: Number(raw?.averageTicket) || 0,
    };
  }
}
