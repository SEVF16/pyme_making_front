import { Component, OnInit, computed, signal } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { LucideAngularModule, Plus, RefreshCw, Search, TriangleAlert, Users } from 'lucide-angular';
import { CustomersService } from '../../services/customers/customers.service';
import { InvoicesService } from '../../services/invoices/invoices.service';
import { ICreateCustomerDto, ICustomer } from '../../interfaces/customers/customers.interfaces';
import { InvoiceResponseDto } from '../../interfaces/invoice.interfaces';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { CustomerFormComponent } from './customer-form/customer-form.component';
import { DataChangeEvent } from '../../shared/interfaces/data-change-event.interface';
import { Customer } from '../../interfaces/customers/customers.models';
import { NotificationService } from '../../shared/services/notification.service';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { escapeHtml, statusBadgeHtml } from '../../shared/utils/status-badges';

/** Cantidad de registros que se traen de cada lista (la tabla pagina en el cliente) */
const LIMIT = 100;

type CustomerFilter = '' | 'business' | 'individual' | 'debt' | 'inactive';

const STATUS_LABELS: Record<string, string> = { active: 'Activo', inactive: 'Inactivo', blocked: 'Bloqueado' };
const STATUS_BADGE: Record<string, string> = { active: 'success', inactive: 'neutral', blocked: 'danger' };

/** Lo que el cliente ha comprado y debe, calculado con sus facturas */
interface CustomerBilling {
  billed: number;
  invoices: number;
  pending: number;
  overdue: number;
}

/** Fila del listado: el cliente más lo que se calcula para mostrarlo */
interface CustomerRow extends ICustomer, CustomerBilling {
  name: string;
  initials: string;
  typeLabel: string;
  statusKey: string;
}

@Component({
  selector: 'app-customers',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomDataTableComponent,
       LucideAngularModule, ButtonLibComponent, SidebarViewComponent, CustomerFormComponent],
  templateUrl: './customers.component.html',
  styleUrl: './customers.component.scss',
})
export class CustomersComponent implements OnInit {
  readonly CustomersIcon = Users;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly SearchIcon = Search;
  readonly AlertIcon = TriangleAlert;

  readonly customers = signal<ICustomer[]>([]);
  readonly billing = signal<Record<string, CustomerBilling>>({});
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly hasMoreCustomers = signal(false);
  readonly hasMoreInvoices = signal(false);

  readonly search = signal('');
  readonly filter = signal<CustomerFilter>('');

  /** Clientes con los datos listos para mostrar */
  private readonly rows = computed<CustomerRow[]>(() => {
    const billing = this.billing();
    return this.customers().map(customer => {
      const name = (customer.fullName || `${customer.firstName || ''} ${customer.lastName || ''}`).trim() || customer.email;
      const b = (customer.id && billing[customer.id]) || { billed: 0, invoices: 0, pending: 0, overdue: 0 };
      return {
        ...customer,
        ...b,
        name,
        initials: name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?',
        typeLabel: customer.customerType === 'business' ? 'Empresa' : 'Persona',
        statusKey: customer.status || 'active',
      };
    });
  });

  readonly counts = computed(() => {
    const rows = this.rows();
    return {
      all: rows.length,
      business: rows.filter(c => c.customerType === 'business').length,
      individual: rows.filter(c => c.customerType !== 'business').length,
      debt: rows.filter(c => c.pending > 0).length,
      inactive: rows.filter(c => c.statusKey !== 'active').length,
    };
  });

  /** "Inactivos" solo aparece si hay clientes que no están activos (o está elegido) */
  readonly filters = computed<{ value: CustomerFilter; label: string; count: number }[]>(() => {
    const c = this.counts();
    const list: { value: CustomerFilter; label: string; count: number }[] = [
      { value: '', label: 'Todos', count: c.all },
      { value: 'business', label: 'Empresas', count: c.business },
      { value: 'individual', label: 'Personas', count: c.individual },
      { value: 'debt', label: 'Con saldo por cobrar', count: c.debt },
    ];
    if (c.inactive > 0 || this.filter() === 'inactive') list.push({ value: 'inactive', label: 'Inactivos', count: c.inactive });
    return list;
  });

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const filter = this.filter();
    return this.rows().filter(c =>
      (filter === '' ||
        (filter === 'business' && c.customerType === 'business') ||
        (filter === 'individual' && c.customerType !== 'business') ||
        (filter === 'debt' && c.pending > 0) ||
        (filter === 'inactive' && c.statusKey !== 'active')) &&
      (!term || [c.name, c.rut, c.email, c.phone, c.city].some(v => (v || '').toLowerCase().includes(term)))
    );
  });

  readonly hasFilters = computed(() => !!(this.search().trim() || this.filter()));

  /** Indicadores sobre todos los clientes cargados */
  readonly kpis = computed(() => {
    const rows = this.rows();
    const billed = rows.reduce((sum, c) => sum + c.billed, 0);
    const best = rows.reduce<CustomerRow | null>((top, c) => (c.billed > (top?.billed ?? 0) ? c : top), null);
    return {
      total: rows.length,
      businesses: rows.filter(c => c.customerType === 'business').length,
      individuals: rows.filter(c => c.customerType !== 'business').length,
      billed,
      invoices: rows.reduce((sum, c) => sum + c.invoices, 0),
      pending: rows.reduce((sum, c) => sum + c.pending, 0),
      overdue: rows.reduce((sum, c) => sum + c.overdue, 0),
      debtors: rows.filter(c => c.pending > 0).length,
      best,
      bestShare: best && billed > 0 ? Math.round((best.billed / billed) * 100) : 0,
    };
  });

  // ===== Creación =====
  formSidebarConfig: SidebarConfig = { visible: false, position: 'right', size: 'large' };
  readonly formValid = signal(false);
  readonly saving = signal(false);
  private customer: Customer | null = null;

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'name',
      header: 'Cliente',
      customRender: (c: CustomerRow) =>
        `<span class="user-cell">` +
          `<span class="mini-avatar lg" aria-hidden="true">${escapeHtml(c.initials)}</span>` +
          `<span class="user-cell-text">` +
            `<span class="cell-title">${escapeHtml(c.name)}</span>` +
            `<span class="cell-sub d-block"><span class="font-mono">${escapeHtml(c.rut)}</span> · ${escapeHtml(c.typeLabel)}</span>` +
          `</span>` +
        `</span>`
    },
    {
      field: 'email',
      header: 'Contacto',
      customRender: (c: CustomerRow) =>
        `<span>${escapeHtml(c.email || '—')}</span>` +
        (c.phone ? `<span class="cell-sub d-block">${escapeHtml(c.phone)}</span>` : '')
    },
    {
      field: 'city',
      header: 'Ciudad',
      width: '140px',
      customRender: (c: CustomerRow) => escapeHtml(c.city || '—')
    },
    {
      field: 'billed',
      header: 'Facturado',
      width: '150px',
      customRender: (c: CustomerRow) => c.invoices > 0
        ? `<span class="cell-title">${this.formatCurrency(c.billed)}</span>` +
          `<span class="cell-sub d-block">${c.invoices} ${c.invoices === 1 ? 'factura' : 'facturas'}</span>`
        : `<span class="cell-sub">Sin facturas</span>`
    },
    {
      field: 'pending',
      header: 'Por cobrar',
      width: '150px',
      customRender: (c: CustomerRow) => {
        if (c.pending > 0) {
          return `<span class="cell-title">${this.formatCurrency(c.pending)}</span>` +
            (c.overdue > 0 ? ` <span class="badge danger">${c.overdue} ${c.overdue === 1 ? 'vencida' : 'vencidas'}</span>` : '');
        }
        return c.invoices > 0 ? `<span class="cell-sub">Al día</span>` : `<span class="cell-sub">—</span>`;
      }
    },
    {
      field: 'status',
      header: 'Estado',
      width: '120px',
      customRender: (c: CustomerRow) =>
        statusBadgeHtml(STATUS_LABELS[c.statusKey] || c.statusKey, STATUS_BADGE[c.statusKey] || 'neutral')
    },
    {
      field: 'actions',
      header: 'Acciones',
      width: '110px',
      align: 'center',
      actions: [
        {
          label: 'Ver',
          icon: 'eye',
          severity: 'info',
          tooltip: 'Ver ficha del cliente',
          command: (rowData) => this.customerDetail(rowData)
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
    emptyMessage: 'No hay clientes con esos filtros',
    tableStyleClass: 'table-hover'
  });

  constructor(
    private customersService: CustomersService,
    private invoicesService: InvoicesService,
    private notificationService: NotificationService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.loadCustomers();
  }

  loadCustomers(): void {
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      customers: this.customersService.getCustomers({ limit: LIMIT, offset: 0, sortField: 'createdAt', sortDirection: 'DESC' }),
      // Las facturas son un complemento: si fallan, el listado se muestra igual sin montos
      invoices: this.invoicesService.getInvoices({ limit: LIMIT, page: 1 }).pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ customers, invoices }) => {
        this.customers.set(customers.data.result);
        this.hasMoreCustomers.set(!!customers.data.hasNext);
        this.billing.set(this.summarizeInvoices(invoices?.data?.result || []));
        this.hasMoreInvoices.set(!!invoices?.data?.hasNext);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'No se pudieron cargar los clientes'));
        this.loading.set(false);
      }
    });
  }

  /** Facturado y saldo por cliente (mismas reglas que la ficha del cliente) */
  private summarizeInvoices(invoices: InvoiceResponseDto[]): Record<string, CustomerBilling> {
    const result: Record<string, CustomerBilling> = {};
    for (const invoice of invoices) {
      if (!invoice.customerId) continue;
      const entry = (result[invoice.customerId] ||= { billed: 0, invoices: 0, pending: 0, overdue: 0 });
      const total = Number(invoice.total) || 0;
      if (!['draft', 'cancelled'].includes(invoice.status)) {
        entry.billed += total;
        entry.invoices += 1;
      }
      // Solo cuentan como vencidas las facturas que aún se deben (no borradores ni pagadas)
      if (['sent', 'overdue'].includes(invoice.status)) {
        entry.pending += total;
        if (invoice.status === 'overdue' || invoice.isOverdue) entry.overdue += 1;
      }
    }
    return result;
  }

  setFilter(value: CustomerFilter): void {
    this.filter.set(value);
  }

  clearFilters(): void {
    this.search.set('');
    this.filter.set('');
  }

  private customerDetail(rowData: any): void {
    if (!rowData?.id) return;
    // Navega a /customers/:id (ruta relativa al módulo/route actual)
    this.router.navigate([rowData.id], { relativeTo: this.route });
  }

  // ===== Creación =====

  openFormSidebar(): void {
    this.customer = null;
    this.formValid.set(false);
    this.formSidebarConfig.visible = true;
  }

  closeFormSidebar(): void {
    this.formSidebarConfig.visible = false;
    this.customer = null;
  }

  onCustomerEventChange(event: DataChangeEvent<ICreateCustomerDto>): void {
    this.formValid.set(event.isValid);
    this.customer = new Customer(event.data);
  }

  saveCustomer(): void {
    if (!this.customer || !this.formValid() || this.saving()) return;

    this.saving.set(true);
    this.customersService.createCustomer(this.customer.toCreateDto()).subscribe({
      next: () => {
        this.saving.set(false);
        this.notificationService.showSuccess('Cliente creado con éxito');
        this.closeFormSidebar();
        this.loadCustomers();
      },
      error: (error) => {
        this.saving.set(false);
        this.notificationService.showError(apiErrorMessage(error, 'Error al crear el cliente'));
      }
    });
  }

  formatCurrency(amount: number | string | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(amount) || 0);
  }
}
