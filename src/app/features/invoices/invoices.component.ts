// invoices.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { InvoicesService } from '../../services/invoices/invoices.service';
import {
  InvoiceResponseDto,
  InvoiceQueryDto,
  INVOICE_STATUS_LABELS,
  INVOICE_TYPE_LABELS
} from '../../interfaces/invoice.interfaces';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { FileText, Plus, RefreshCw, Trash2, TriangleAlert, LucideAngularModule } from 'lucide-angular';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { InvoiceFormComponent } from './invoice-form/invoice-form.component';
import { toLocalDate } from '../../shared/utils/date.util';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { INVOICE_STATUS_BADGE, statusBadgeHtml } from '../../shared/utils/status-badges';
import { InvoiceStatsDto, InvoiceStatus } from '../../interfaces/invoice.interfaces';

@Component({
  selector: 'app-invoices',
  standalone: true,
  imports: [
    CommonModule,
    CustomDataTableComponent,
    ButtonLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    InvoiceFormComponent
  ],
  templateUrl: './invoices.component.html',
  styleUrl: './invoices.component.scss'
})
export class InvoicesComponent implements OnInit {
  readonly FileTextIcon = FileText;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly TrashIcon = Trash2;
  readonly AlertIcon = TriangleAlert;

  invoices = signal<InvoiceResponseDto[]>([]);
  loading = signal<boolean>(false);
  error = signal<string | null>(null);
  stats = signal<InvoiceStatsDto | null>(null);

  /** Filtro por estado (server-side) */
  readonly status = signal<InvoiceStatus | ''>('');
  readonly statusFilters: { value: InvoiceStatus | ''; label: string }[] = [
    { value: '', label: 'Todas' },
    { value: 'draft', label: 'Borradores' },
    { value: 'sent', label: 'Enviadas' },
    { value: 'overdue', label: 'Vencidas' },
    { value: 'paid', label: 'Pagadas' },
    { value: 'cancelled', label: 'Anuladas' },
  ];

  /** Confirmación de eliminación (en vez de confirm() del navegador) */
  readonly toDelete = signal<InvoiceResponseDto | null>(null);
  readonly deleting = signal(false);

  /** Cliente preseleccionado al crear desde su ficha (?customerId=) */
  presetCustomerId: string | null = null;

  readonly averageLabel = computed(() => {
    const s = this.stats();
    return s ? `Promedio ${this.formatCurrency(s.averageInvoiceAmount)} por factura` : '';
  });

  // Configuración de tabla
  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'invoiceNumber',
      header: 'N° Factura',
      width: '170px',
      customRender: (row: InvoiceResponseDto) => `<span class="cell-title font-mono">${row.invoiceNumber}</span>`
    },
    {
      field: 'customerData.name',
      header: 'Cliente',
      customRender: (row: InvoiceResponseDto) =>
        `<span class="cell-title">${this.escape(row.customerData?.name || 'Consumidor final')}</span>` +
        `<span class="cell-sub d-block">${INVOICE_TYPE_LABELS[row.type] || row.type}</span>`
    },
    {
      field: 'issueDate',
      header: 'Emisión',
      width: '120px',
      customRender: (row: InvoiceResponseDto) => this.formatDate(row.issueDate)
    },
    {
      field: 'dueDate',
      header: 'Vencimiento',
      width: '130px',
      customRender: (row: InvoiceResponseDto) => row.dueDate
        ? (row.isOverdue ? `<span class="pd-out">${this.formatDate(row.dueDate)}</span>` : this.formatDate(row.dueDate))
        : '—'
    },
    {
      field: 'total',
      header: 'Total',
      width: '130px',
      align: 'right',
      customRender: (row: InvoiceResponseDto) => `<span class="num">${this.formatCurrency(row.total)}</span>`
    },
    {
      field: 'status',
      header: 'Estado',
      width: '130px',
      customRender: (row: InvoiceResponseDto) =>
        statusBadgeHtml(INVOICE_STATUS_LABELS[row.status] || row.status, INVOICE_STATUS_BADGE[row.status])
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
          command: (row: InvoiceResponseDto) => this.viewInvoice(row)
        },
        {
          label: 'Eliminar',
          icon: 'delete',
          severity: 'danger',
          tooltip: 'Eliminar borrador',
          command: (row: InvoiceResponseDto) => this.toDelete.set(row),
          visible: (row: InvoiceResponseDto) => this.canDelete(row)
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
    emptyMessage: 'No hay facturas con este filtro',
    tableStyleClass: 'table-hover'
  });

  /** Panel lateral de creación */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  constructor(
    private invoicesService: InvoicesService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.loadInvoices();
    this.loadStats();

    // Accesos directos: ?new=1 abre el formulario (?customerId= lo preselecciona)
    const query = this.route.snapshot.queryParamMap;
    if (query.get('new') === '1') {
      this.presetCustomerId = query.get('customerId');
      this.createInvoice();
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  /** Trae hasta 100 facturas; la tabla pagina en el cliente */
  loadInvoices(): void {
    this.loading.set(true);
    this.error.set(null);

    const params: InvoiceQueryDto = {
      page: 1,
      limit: 100,
      sortBy: 'createdAt',
      sortOrder: 'DESC',
      status: this.status() || undefined,
    };

    this.invoicesService.getInvoices(params).subscribe({
      next: (response) => {
        this.invoices.set(response.data.result);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar facturas'));
        this.loading.set(false);
      }
    });
  }

  private loadStats(): void {
    this.invoicesService.getStats().subscribe({
      next: response => {
        const s: any = response.data || {};
        this.stats.set({
          totalInvoices: Number(s.totalInvoices) || 0,
          totalSales: Number(s.totalSales) || 0,
          totalPaid: Number(s.totalPaid) || 0,
          totalPending: Number(s.totalPending) || 0,
          totalOverdue: Number(s.totalOverdue) || 0,
          averageInvoiceAmount: Number(s.averageInvoiceAmount) || 0,
        });
      },
      error: () => this.stats.set(null),
    });
  }

  setStatus(status: InvoiceStatus | ''): void {
    this.status.set(status);
    this.loadInvoices();
  }

  refresh(): void {
    this.loadInvoices();
    this.loadStats();
  }

  createInvoice(): void {
    this.formSidebar.visible = true;
  }

  closeForm(): void {
    this.formSidebar.visible = false;
    this.presetCustomerId = null;
  }

  /** Factura creada: se abre su ficha */
  onFormSaved(id: string): void {
    this.closeForm();
    this.router.navigate(['/invoices', id]);
  }

  viewInvoice(invoice: InvoiceResponseDto): void {
    this.router.navigate(['/invoices', invoice.id]);
  }

  confirmDelete(): void {
    const invoice = this.toDelete();
    if (!invoice || this.deleting()) return;
    this.deleting.set(true);
    this.invoicesService.deleteInvoice(invoice.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.toDelete.set(null);
        this.refresh();
      },
      error: (error) => {
        this.deleting.set(false);
        this.toDelete.set(null);
        this.error.set(apiErrorMessage(error, 'Error al eliminar la factura'));
      }
    });
  }

  // ===== UTILIDADES =====

  formatDate(date: Date | string): string {
    if (!date) return '—';
    return toLocalDate(date).toLocaleDateString('es-CL', { year: 'numeric', month: '2-digit', day: '2-digit' });
  }

  formatCurrency(amount: number): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', minimumFractionDigits: 0 }).format(Number(amount) || 0);
  }

  canDelete(invoice: InvoiceResponseDto): boolean {
    return invoice.status === 'draft';
  }

  private escape(value: string): string {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
  }
}
