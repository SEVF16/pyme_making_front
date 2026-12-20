// quotations.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { QuotationsService } from '../../services/quotations/quotations.service';
import {
  QuotationResponseDto,
  QuotationStatus,
  QUOTATION_STATUS_LABELS
} from '../../interfaces/quotation.interfaces';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { FileSignature, Plus, RefreshCw, Trash2, TriangleAlert, LucideAngularModule } from 'lucide-angular';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { toLocalDate } from '../../shared/utils/date.util';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { QUOTATION_STATUS_BADGE, escapeHtml, statusBadgeHtml } from '../../shared/utils/status-badges';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { QuotationFormComponent } from './quotation-form/quotation-form.component';

interface QuotationKpis {
  total: number;
  totalValue: number;
  averageValue: number;
  draft: number;
  sent: number;
  accepted: number;
  converted: number;
  rejected: number;
}

@Component({
  selector: 'app-quotations',
  standalone: true,
  imports: [
    CommonModule,
    CustomDataTableComponent,
    ButtonLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    QuotationFormComponent
  ],
  templateUrl: './quotations.component.html',
  styleUrl: './quotations.component.scss'
})
export class QuotationsComponent implements OnInit {
  readonly QuotationIcon = FileSignature;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly TrashIcon = Trash2;
  readonly AlertIcon = TriangleAlert;

  quotations = signal<QuotationResponseDto[]>([]);
  loading = signal<boolean>(false);
  error = signal<string | null>(null);
  readonly kpis = signal<QuotationKpis | null>(null);

  /** Filtro por estado (server-side) */
  readonly status = signal<QuotationStatus | ''>('');
  readonly statusFilters: { value: QuotationStatus | ''; label: string }[] = [
    { value: '', label: 'Todas' },
    { value: 'DRAFT', label: 'Borradores' },
    { value: 'SENT', label: 'Enviadas' },
    { value: 'ACCEPTED', label: 'Aceptadas' },
    { value: 'CONVERTED', label: 'Convertidas' },
    { value: 'REJECTED', label: 'Rechazadas' },
    { value: 'EXPIRED', label: 'Expiradas' },
  ];

  /** Confirmación de eliminación (en vez de confirm() del navegador) */
  readonly toDelete = signal<QuotationResponseDto | null>(null);
  readonly deleting = signal(false);

  /** Cliente preseleccionado al crear desde su ficha (?customerId=) */
  presetCustomerId: string | null = null;

  /** % de cotizaciones respondidas que el cliente aceptó (aceptadas + convertidas) */
  readonly acceptanceRate = computed(() => {
    const k = this.kpis();
    if (!k) return null;
    const won = k.accepted + k.converted;
    const answered = won + k.rejected;
    return answered > 0 ? Math.round((won / answered) * 100) : null;
  });

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'quotationNumber',
      header: 'N° Cotización',
      width: '150px',
      customRender: (row: QuotationResponseDto) => `<span class="cell-title font-mono">${escapeHtml(row.quotationNumber)}</span>`
    },
    {
      field: 'customerData',
      header: 'Cliente',
      customRender: (row: QuotationResponseDto) =>
        `<span class="cell-title">${escapeHtml(row.customerData?.name || 'Sin cliente')}</span>` +
        (row.customerData?.rut ? `<span class="cell-sub d-block">${escapeHtml(row.customerData.rut)}</span>` : '')
    },
    {
      field: 'issueDate',
      header: 'Emisión',
      width: '120px',
      customRender: (row: QuotationResponseDto) => this.formatDate(row.issueDate)
    },
    {
      field: 'validUntil',
      header: 'Vigencia',
      width: '150px',
      customRender: (row: QuotationResponseDto) => this.validityHtml(row)
    },
    {
      field: 'total',
      header: 'Total',
      width: '130px',
      align: 'right',
      customRender: (row: QuotationResponseDto) => `<span class="num">${this.formatCurrency(row.total, row.currency)}</span>`
    },
    {
      field: 'status',
      header: 'Estado',
      width: '130px',
      customRender: (row: QuotationResponseDto) =>
        statusBadgeHtml(QUOTATION_STATUS_LABELS[row.status] || row.status, QUOTATION_STATUS_BADGE[row.status])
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
          command: (row: QuotationResponseDto) => this.viewQuotation(row)
        },
        {
          label: 'Eliminar',
          icon: 'delete',
          severity: 'danger',
          tooltip: 'Eliminar borrador',
          command: (row: QuotationResponseDto) => this.toDelete.set(row),
          visible: (row: QuotationResponseDto) => row.status === 'DRAFT'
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
    emptyMessage: 'No hay cotizaciones con este filtro',
    tableStyleClass: 'table-hover'
  });

  /** Panel lateral de creación */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  constructor(
    private quotationsService: QuotationsService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.loadQuotations();
    this.loadStats();

    // Accesos directos: ?new=1 abre el formulario (?customerId= lo preselecciona)
    const query = this.route.snapshot.queryParamMap;
    if (query.get('new') === '1') {
      this.presetCustomerId = query.get('customerId');
      this.createNewQuotation();
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  private get companyId(): string {
    return localStorage.getItem('tenant_id') || '';
  }

  /** Trae hasta 100 cotizaciones; la tabla pagina en el cliente */
  loadQuotations(): void {
    this.loading.set(true);
    this.error.set(null);

    this.quotationsService.getQuotations({
      page: 1,
      pageSize: 100,
      companyId: this.companyId,
      status: this.status() || undefined,
    }).subscribe({
      next: (response) => {
        this.quotations.set(response.result || []);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar las cotizaciones'));
        this.loading.set(false);
      }
    });
  }

  private loadStats(): void {
    this.quotationsService.getStats(this.companyId).subscribe({
      next: s => {
        const n = (v: unknown) => Number(v) || 0;
        this.kpis.set({
          total: n(s?.totalQuotations),
          totalValue: n(s?.totalValue),
          averageValue: n(s?.averageValue),
          draft: n(s?.draftCount),
          sent: n(s?.sentCount),
          accepted: n(s?.acceptedCount),
          converted: n(s?.convertedCount),
          rejected: n(s?.rejectedCount),
        });
      },
      error: () => this.kpis.set(null),
    });
  }

  setStatus(status: QuotationStatus | ''): void {
    this.status.set(status);
    this.loadQuotations();
  }

  refresh(): void {
    this.loadQuotations();
    this.loadStats();
  }

  viewQuotation(quotation: QuotationResponseDto): void {
    this.router.navigate(['/quotations', quotation.id]);
  }

  confirmDelete(): void {
    const quotation = this.toDelete();
    if (!quotation || this.deleting()) return;
    this.deleting.set(true);
    this.quotationsService.deleteQuotation(quotation.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.toDelete.set(null);
        this.refresh();
      },
      error: (error) => {
        this.deleting.set(false);
        this.toDelete.set(null);
        this.error.set(apiErrorMessage(error, 'Error al eliminar la cotización'));
      }
    });
  }

  createNewQuotation(): void {
    this.formSidebar.visible = true;
  }

  closeForm(): void {
    this.formSidebar.visible = false;
    this.presetCustomerId = null;
  }

  /** Registro creado: se abre su ficha */
  onFormSaved(id: string): void {
    this.closeForm();
    this.router.navigate(['/quotations', id]);
  }

  // ===== UTILIDADES =====

  /** Fecha de vigencia + días restantes (solo para las que siguen abiertas) */
  private validityHtml(row: QuotationResponseDto): string {
    const date = this.formatDate(row.validUntil);
    if (!['DRAFT', 'SENT'].includes(row.status)) return date;
    if (row.isExpired) return `${date}<span class="cell-sub d-block pd-out">Vencida</span>`;
    const days = Number(row.daysUntilExpiry);
    if (!Number.isFinite(days)) return date;
    const text = days === 0 ? 'Vence hoy' : `Quedan ${days} ${days === 1 ? 'día' : 'días'}`;
    return `${date}<span class="cell-sub d-block${days <= 3 ? ' pd-out' : ''}">${text}</span>`;
  }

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
