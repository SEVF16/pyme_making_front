// payments.component.ts
import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { PaymentsService } from '../../services/payments/payments.service';
import {
  PaymentResponseDto,
  PaymentQueryDto,
  PaymentStatsDto,
  PaymentStatus,
  PaymentType,
  PAYMENT_STATUS_LABELS,
  PAYMENT_METHOD_LABELS
} from '../../interfaces/payment.interfaces';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { CreditCard, Plus, RefreshCw, Trash2, TriangleAlert, LucideAngularModule } from 'lucide-angular';
import { toLocalDate } from '../../shared/utils/date.util';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { PAYMENT_STATUS_BADGE, escapeHtml, statusBadgeHtml } from '../../shared/utils/status-badges';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { PaymentFormComponent } from './payment-form/payment-form.component';

@Component({
  selector: 'app-payments',
  standalone: true,
  imports: [
    CommonModule,
    CustomDataTableComponent,
    ButtonLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    PaymentFormComponent
  ],
  templateUrl: './payments.component.html',
  styleUrl: './payments.component.scss'
})
export class PaymentsComponent implements OnInit {
  readonly PaymentIcon = CreditCard;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly TrashIcon = Trash2;
  readonly AlertIcon = TriangleAlert;

  payments = signal<PaymentResponseDto[]>([]);
  loading = signal<boolean>(false);
  error = signal<string | null>(null);
  readonly stats = signal<PaymentStatsDto | null>(null);

  /** Filtros (server-side) */
  readonly type = signal<PaymentType | ''>('');
  readonly status = signal<PaymentStatus | ''>('');
  readonly typeFilters: { value: PaymentType | ''; label: string }[] = [
    { value: '', label: 'Todos' },
    { value: 'INBOUND', label: 'Recibidos' },
    { value: 'OUTBOUND', label: 'Realizados' },
  ];
  readonly statusFilters: { value: PaymentStatus | ''; label: string }[] = [
    { value: '', label: 'Todos los estados' },
    { value: 'PENDING', label: 'Pendientes' },
    { value: 'COMPLETED', label: 'Completados' },
    { value: 'FAILED', label: 'Fallidos' },
    { value: 'CANCELLED', label: 'Cancelados' },
    { value: 'REFUNDED', label: 'Reembolsados' },
  ];

  /** Confirmación de eliminación (en vez de confirm() del navegador) */
  readonly toDelete = signal<PaymentResponseDto | null>(null);
  readonly deleting = signal(false);

  /** Pago preparado desde la ficha de una factura u orden de compra (?invoiceId= / ?purchaseOrderId= y &amount=) */
  presetInvoiceId: string | null = null;
  presetPurchaseOrderId: string | null = null;
  presetAmount: number | null = null;

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'paymentNumber',
      header: 'N° Pago',
      width: '150px',
      customRender: (row: PaymentResponseDto) => `<span class="cell-title font-mono">${escapeHtml(row.paymentNumber)}</span>`
    },
    {
      field: 'type',
      header: 'Tipo',
      width: '130px',
      customRender: (row: PaymentResponseDto) => row.type === 'INBOUND'
        ? '<span class="pd-in">↓ Recibido</span>'
        : '<span class="pd-out">↑ Realizado</span>'
    },
    {
      field: 'partnerData',
      header: 'Contraparte / documento',
      customRender: (row: PaymentResponseDto) => {
        const doc = row.invoiceId ? 'Factura' : row.purchaseOrderId ? 'Orden de compra' : 'Sin documento';
        return `<span class="cell-title">${escapeHtml(row.partnerData?.name || '—')}</span>` +
          `<span class="cell-sub d-block">${doc}${row.transactionReference ? ' · Ref. ' + escapeHtml(row.transactionReference) : ''}</span>`;
      }
    },
    {
      field: 'paymentMethod',
      header: 'Medio',
      width: '150px',
      customRender: (row: PaymentResponseDto) => PAYMENT_METHOD_LABELS[row.paymentMethod] || row.paymentMethod
    },
    {
      field: 'paymentDate',
      header: 'Fecha',
      width: '110px',
      customRender: (row: PaymentResponseDto) => this.formatDate(row.paymentDate)
    },
    {
      field: 'amount',
      header: 'Monto',
      width: '130px',
      align: 'right',
      customRender: (row: PaymentResponseDto) => `<span class="num">${this.formatCurrency(row.amount, row.currency)}</span>`
    },
    {
      field: 'status',
      header: 'Estado',
      width: '130px',
      customRender: (row: PaymentResponseDto) =>
        statusBadgeHtml(PAYMENT_STATUS_LABELS[row.status] || row.status, PAYMENT_STATUS_BADGE[row.status])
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
          command: (row: PaymentResponseDto) => this.viewPayment(row)
        },
        {
          label: 'Eliminar',
          icon: 'delete',
          severity: 'danger',
          tooltip: 'Eliminar pago',
          command: (row: PaymentResponseDto) => this.toDelete.set(row),
          visible: (row: PaymentResponseDto) => this.canDelete(row)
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
    emptyMessage: 'No hay pagos con este filtro',
    tableStyleClass: 'table-hover'
  });

  /** Panel lateral de creación */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  constructor(
    private paymentsService: PaymentsService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.loadPayments();
    this.loadStats();

    // Accesos directos: ?new=1 abre el formulario (?invoiceId=&amount= lo prellenan)
    const query = this.route.snapshot.queryParamMap;
    if (query.get('new') === '1') {
      this.presetInvoiceId = query.get('invoiceId');
      this.presetPurchaseOrderId = query.get('purchaseOrderId');
      const amount = Number(query.get('amount'));
      this.presetAmount = amount > 0 ? amount : null;
      this.createPayment();
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  /** Trae hasta 100 pagos; la tabla pagina en el cliente */
  loadPayments(): void {
    this.loading.set(true);
    this.error.set(null);

    const params: PaymentQueryDto = {
      page: 1,
      limit: 100,
      sortBy: 'paymentDate',
      sortOrder: 'DESC',
      type: this.type() || undefined,
      status: this.status() || undefined,
    };

    this.paymentsService.getPayments(params).subscribe({
      next: (response) => {
        this.payments.set(response.data?.result || []);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar pagos'));
        this.loading.set(false);
      }
    });
  }

  private loadStats(): void {
    this.paymentsService.getStats().subscribe({
      next: response => {
        const s: any = response.data || {};
        const n = (v: unknown) => Number(v) || 0;
        this.stats.set({
          totalPayments: n(s.totalPayments),
          totalInbound: n(s.totalInbound),
          totalOutbound: n(s.totalOutbound),
          totalPending: n(s.totalPending),
          totalCompleted: n(s.totalCompleted),
          totalFailed: n(s.totalFailed),
          totalRefunded: n(s.totalRefunded),
          totalAmountInbound: n(s.totalAmountInbound),
          totalAmountOutbound: n(s.totalAmountOutbound),
        });
      },
      error: () => this.stats.set(null),
    });
  }

  setType(type: PaymentType | ''): void {
    this.type.set(type);
    this.loadPayments();
  }

  setStatus(status: PaymentStatus | ''): void {
    this.status.set(status);
    this.loadPayments();
  }

  refresh(): void {
    this.loadPayments();
    this.loadStats();
  }

  createPayment(): void {
    this.formSidebar.visible = true;
  }

  closeForm(): void {
    this.formSidebar.visible = false;
    this.presetInvoiceId = null;
    this.presetPurchaseOrderId = null;
    this.presetAmount = null;
  }

  /** Registro creado: se abre su ficha */
  onFormSaved(id: string): void {
    this.closeForm();
    this.router.navigate(['/payments', id]);
  }

  viewPayment(payment: PaymentResponseDto): void {
    this.router.navigate(['/payments', payment.id]);
  }

  /** La API solo permite eliminar pagos pendientes o fallidos */
  canDelete(payment: PaymentResponseDto): boolean {
    return ['PENDING', 'PROCESSING', 'FAILED'].includes(payment.status);
  }

  confirmDelete(): void {
    const payment = this.toDelete();
    if (!payment || this.deleting()) return;
    this.deleting.set(true);
    this.paymentsService.deletePayment(payment.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.toDelete.set(null);
        this.refresh();
      },
      error: (error) => {
        this.deleting.set(false);
        this.toDelete.set(null);
        this.error.set(apiErrorMessage(error, 'Error al eliminar el pago'));
      }
    });
  }

  // ===== UTILIDADES =====

  formatDate(date: Date | string): string {
    if (!date) return '—';
    return toLocalDate(date).toLocaleDateString('es-CL', { year: 'numeric', month: '2-digit', day: '2-digit' });
  }

  formatCurrency(amount: number | string | null | undefined, currency: string = 'CLP'): string {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: currency || 'CLP',
      minimumFractionDigits: 0
    }).format(Number(amount) || 0);
  }
}
