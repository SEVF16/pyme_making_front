import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { Router } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { Building2, LucideAngularModule, Plus, RefreshCw, Search, Trash2, TriangleAlert } from 'lucide-angular';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { SuppliersService } from '../../services/suppliers/suppliers.service';
import { PurchaseOrdersService } from '../../services/purchase-orders/purchase-orders.service';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { SupplierFormComponent } from './supplier-form/supplier-form.component';
import { DataChangeEvent } from '../../shared/interfaces/data-change-event.interface';
import {
  ICreateSupplierDto,
  ISupplier,
  SupplierStatus,
  SUPPLIER_STATUS_LABELS,
} from '../../interfaces/suppliers/suppliers.interfaces';
import { PurchaseOrderResponseDto } from '../../interfaces/purchase-order.interfaces';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { escapeHtml, statusBadgeHtml } from '../../shared/utils/status-badges';

/** Cantidad de registros que se traen de cada lista (la tabla pagina en el cliente) */
const LIMIT = 100;

const SUPPLIER_STATUS_BADGE: Record<string, string> = { active: 'success', inactive: 'neutral', blocked: 'danger' };

const PAYMENT_TERM_LABELS: Record<string, string> = { NET: 'Neto', END_OF_MONTH: 'Fin de mes', IMMEDIATE: 'Contado', ADVANCE: 'Anticipado' };

/** Compras acumuladas de un proveedor, calculadas con sus órdenes */
interface SupplierPurchases {
  total: number;
  orders: number;
  open: number;
}

@Component({
  selector: 'app-suppliers',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomDataTableComponent,
    LucideAngularModule, ButtonLibComponent, SidebarViewComponent, SupplierFormComponent, ToastModule],
  templateUrl: './suppliers.component.html',
  styleUrl: './suppliers.component.scss',
  providers: [MessageService]
})
export class SuppliersComponent implements OnInit {
  readonly SupplierIcon = Building2;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly SearchIcon = Search;
  readonly TrashIcon = Trash2;
  readonly AlertIcon = TriangleAlert;

  readonly suppliers = signal<ISupplier[]>([]);
  readonly purchases = signal<Record<string, SupplierPurchases>>({});
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly totalSuppliers = signal(0);

  readonly search = signal('');
  readonly status = signal<SupplierStatus | ''>('');
  readonly statusFilters: { value: SupplierStatus | ''; label: string }[] = [
    { value: '', label: 'Todos' },
    { value: 'active', label: 'Activos' },
    { value: 'inactive', label: 'Inactivos' },
    { value: 'blocked', label: 'Bloqueados' },
  ];

  /** Proveedores según el estado y la búsqueda */
  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.status();
    return this.suppliers().filter(s =>
      (!status || s.status === status) &&
      (!term || [s.displayName, s.rut, s.email, s.supplierCode, s.city].some(v => (v || '').toLowerCase().includes(term)))
    );
  });

  readonly statusCounts = computed(() => {
    const counts: Record<string, number> = { '': this.suppliers().length, active: 0, inactive: 0, blocked: 0 };
    this.suppliers().forEach(s => { counts[s.status] = (counts[s.status] || 0) + 1; });
    return counts;
  });

  /** Indicadores sobre todos los proveedores cargados */
  readonly kpis = computed(() => {
    const suppliers = this.suppliers();
    const purchases = Object.values(this.purchases());
    const rated = suppliers.filter(s => Number(s.supplierRating) > 0);
    return {
      active: suppliers.filter(s => s.status === 'active').length,
      blocked: suppliers.filter(s => s.status === 'blocked').length,
      inactive: suppliers.filter(s => s.status === 'inactive').length,
      purchased: purchases.reduce((sum, p) => sum + p.total, 0),
      orders: purchases.reduce((sum, p) => sum + p.orders, 0),
      open: purchases.reduce((sum, p) => sum + p.open, 0),
      rating: rated.length ? rated.reduce((sum, s) => sum + Number(s.supplierRating), 0) / rated.length : null,
      rated: rated.length,
    };
  });

  /** Confirmación de eliminación (en vez de un cuadro aparte con estilos propios) */
  readonly supplierToDelete = signal<ISupplier | null>(null);
  readonly deleting = signal(false);

  // ===== Formulario de creación =====
  readonly formSidebarConfig: SidebarConfig = { visible: false, position: 'right', size: 'full' };
  readonly formValid = signal(false);
  readonly saving = signal(false);
  private pendingDto: ICreateSupplierDto | null = null;

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'displayName',
      header: 'Proveedor',
      customRender: (row: ISupplier) =>
        `<span class="cell-title">${escapeHtml(row.displayName)}</span>` +
        `<span class="cell-sub d-block"><span class="font-mono">${escapeHtml(row.rut)}</span>${row.supplierCode ? ' · ' + escapeHtml(row.supplierCode) : ''}</span>`
    },
    {
      field: 'email',
      header: 'Contacto',
      customRender: (row: ISupplier) =>
        `<span>${escapeHtml(row.email || '—')}</span>` +
        (row.phone ? `<span class="cell-sub d-block">${escapeHtml(row.phone)}</span>` : '')
    },
    {
      field: 'paymentTerms',
      header: 'Condiciones',
      width: '170px',
      customRender: (row: ISupplier) => {
        const terms = row.paymentTerms;
        const pay = !terms ? 'Sin definir' : terms.type === 'IMMEDIATE' ? 'Contado' : `${PAYMENT_TERM_LABELS[terms.type] || terms.type} ${terms.days} días`;
        const lead = row.deliveryLeadTimeDays ? `Entrega en ${row.deliveryLeadTimeDays} días` : 'Entrega sin definir';
        return `<span>${pay}</span><span class="cell-sub d-block">${lead}</span>`;
      }
    },
    {
      field: 'purchased',
      header: 'Comprado',
      width: '150px',
      align: 'right',
      customRender: (row: ISupplier) => {
        const p = this.purchases()[row.id];
        if (!p || !p.orders) return '<span class="cell-sub">Sin compras</span>';
        return `<span class="num">${this.formatCurrency(p.total)}</span>` +
          `<span class="cell-sub d-block">${p.orders} ${p.orders === 1 ? 'orden' : 'órdenes'}${p.open ? ' · ' + p.open + ' abierta' + (p.open === 1 ? '' : 's') : ''}</span>`;
      }
    },
    {
      field: 'supplierRating',
      header: 'Calificación',
      width: '150px',
      customRender: (row: ISupplier) => this.starsHtml(row.supplierRating)
    },
    {
      field: 'status',
      header: 'Estado',
      width: '130px',
      customRender: (row: ISupplier) => statusBadgeHtml(SUPPLIER_STATUS_LABELS[row.status] || row.status, SUPPLIER_STATUS_BADGE[row.status])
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
          command: (row: ISupplier) => this.viewSupplier(row)
        },
        {
          label: 'Eliminar',
          icon: 'delete',
          severity: 'danger',
          tooltip: 'Eliminar proveedor',
          command: (row: ISupplier) => this.supplierToDelete.set(row)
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
    emptyMessage: 'No hay proveedores con este filtro',
    tableStyleClass: 'table-hover'
  });

  constructor(
    private suppliersService: SuppliersService,
    private purchaseOrdersService: PurchaseOrdersService,
    private messageService: MessageService,
    private router: Router,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  /** Trae los proveedores y sus órdenes de compra (para el total comprado) */
  load(): void {
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      suppliers: this.suppliersService.getSuppliers({ limit: LIMIT, offset: 0 }),
      orders: this.purchaseOrdersService.getPurchaseOrders({ page: 1, limit: LIMIT }).pipe(
        catchError(() => of({ data: [] as PurchaseOrderResponseDto[] }))
      ),
    }).subscribe({
      next: ({ suppliers, orders }) => {
        this.suppliers.set(suppliers.data.data || []);
        this.totalSuppliers.set(suppliers.data.total || 0);
        this.purchases.set(this.summarizeOrders(orders.data || []));
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar los proveedores'));
        this.loading.set(false);
      }
    });
  }

  private summarizeOrders(orders: PurchaseOrderResponseDto[]): Record<string, SupplierPurchases> {
    const result: Record<string, SupplierPurchases> = {};
    orders.filter(o => o.status !== 'CANCELLED').forEach(o => {
      const entry = (result[o.supplierId] ||= { total: 0, orders: 0, open: 0 });
      entry.total += Number(o.total) || 0;
      entry.orders += 1;
      if (o.status !== 'RECEIVED') entry.open += 1;
    });
    return result;
  }

  setStatus(status: SupplierStatus | ''): void {
    this.status.set(status);
  }

  // ===== Creación =====

  openFormSidebar(): void {
    this.pendingDto = null;
    this.formValid.set(false);
    this.formSidebarConfig.visible = true;
  }

  closeFormSidebar(): void {
    this.formSidebarConfig.visible = false;
    this.pendingDto = null;
  }

  onSupplierChange(event: DataChangeEvent<ICreateSupplierDto>): void {
    this.formValid.set(event.isValid);
    this.pendingDto = event.data;
  }

  saveSupplier(): void {
    if (!this.pendingDto || !this.formValid() || this.saving()) return;

    this.saving.set(true);
    this.suppliersService.createSupplier(this.pendingDto).subscribe({
      next: (response) => {
        this.saving.set(false);
        this.closeFormSidebar();
        this.messageService.add({ severity: 'success', summary: 'Proveedor creado', detail: 'Ya puedes crearle órdenes de compra.' });
        const id = response?.data?.id;
        if (id) this.router.navigate(['/suppliers', id]); else this.load();
      },
      error: (error) => {
        this.saving.set(false);
        this.messageService.add({ severity: 'error', summary: 'No se pudo guardar', detail: apiErrorMessage(error, 'Error al guardar el proveedor') });
      }
    });
  }

  // ===== Ficha y eliminación =====

  viewSupplier(supplier: ISupplier): void {
    this.router.navigate(['/suppliers', supplier.id]);
  }

  confirmDelete(): void {
    const supplier = this.supplierToDelete();
    if (!supplier || this.deleting()) return;

    this.deleting.set(true);
    this.suppliersService.deleteSupplier(supplier.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.supplierToDelete.set(null);
        this.messageService.add({ severity: 'success', summary: 'Proveedor eliminado', detail: supplier.displayName });
        this.load();
      },
      error: (error) => {
        this.deleting.set(false);
        this.supplierToDelete.set(null);
        this.error.set(apiErrorMessage(error, 'No se pudo eliminar el proveedor'));
      }
    });
  }

  // ===== Utilidades =====

  private starsHtml(rating: number | null | undefined): string {
    const value = Number(rating);
    if (!value || value <= 0) return '<span class="cell-sub">Sin calificar</span>';
    const filled = Math.round(Math.min(5, value));
    const stars = [1, 2, 3, 4, 5].map(i => `<span class="${i <= filled ? 'on' : ''}">★</span>`).join('');
    return `<span class="stars" title="${value.toFixed(1)} de 5">${stars}<span class="stars-value">${value.toFixed(1)}</span></span>`;
  }

  formatCurrency(amount: number | string | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', minimumFractionDigits: 0 }).format(Number(amount) || 0);
  }
}
