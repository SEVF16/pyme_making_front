// purchase-orders.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { PurchaseOrdersService } from '../../services/purchase-orders/purchase-orders.service';
import {
  PurchaseOrderResponseDto,
  PurchaseOrderStatsDto,
  PurchaseOrderStatus,
  PURCHASE_ORDER_STATUS_LABELS,
  PURCHASE_ORDER_TYPE_LABELS
} from '../../interfaces/purchase-order.interfaces';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { Plus, RefreshCw, ShoppingCart, Trash2, TriangleAlert, LucideAngularModule } from 'lucide-angular';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { toLocalDate } from '../../shared/utils/date.util';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { PURCHASE_ORDER_STATUS_BADGE, escapeHtml, statusBadgeHtml } from '../../shared/utils/status-badges';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { PurchaseOrderFormComponent } from './purchase-order-form/purchase-order-form.component';

/** Cantidad de órdenes que se traen (la tabla pagina en el cliente) */
const ORDERS_LIMIT = 100;

/** Estados en los que la mercadería está en camino y la fecha de entrega importa */
const IN_TRANSIT: PurchaseOrderStatus[] = ['SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED'];

@Component({
  selector: 'app-purchase-orders',
  standalone: true,
  imports: [
    CommonModule,
    CustomDataTableComponent,
    ButtonLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    PurchaseOrderFormComponent
  ],
  templateUrl: './purchase-orders.component.html',
  styleUrl: './purchase-orders.component.scss'
})
export class PurchaseOrdersComponent implements OnInit {
  readonly OrderIcon = ShoppingCart;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly TrashIcon = Trash2;
  readonly AlertIcon = TriangleAlert;

  readonly orders = signal<PurchaseOrderResponseDto[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly stats = signal<PurchaseOrderStatsDto | null>(null);

  /** Filtro por estado (en el servidor) */
  readonly status = signal<PurchaseOrderStatus | ''>('');
  readonly statusFilters: { value: PurchaseOrderStatus | ''; label: string }[] = [
    { value: '', label: 'Todas' },
    { value: 'DRAFT', label: 'Borradores' },
    { value: 'PENDING_APPROVAL', label: 'Por aprobar' },
    { value: 'APPROVED', label: 'Aprobadas' },
    { value: 'SENT_TO_SUPPLIER', label: 'Enviadas' },
    { value: 'PARTIALLY_RECEIVED', label: 'Parciales' },
    { value: 'RECEIVED', label: 'Recibidas' },
    { value: 'CANCELLED', label: 'Canceladas' },
  ];

  /** Confirmación de eliminación (en vez de confirm() del navegador) */
  readonly toDelete = signal<PurchaseOrderResponseDto | null>(null);
  readonly deleting = signal(false);

  /** Entregas atrasadas (solo cuando se ven todas las órdenes) */
  readonly lateCount = computed(() =>
    this.status() === '' ? this.orders().filter(o => this.isLate(o)).length : 0
  );

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'orderNumber',
      header: 'N° Orden',
      width: '170px',
      customRender: (row: PurchaseOrderResponseDto) =>
        `<span class="cell-title font-mono">${escapeHtml(row.orderNumber)}</span>` +
        `<span class="cell-sub d-block">Pedida el ${this.formatDate(row.orderDate || row.createdAt)}</span>`
    },
    {
      field: 'supplierData',
      header: 'Proveedor',
      customRender: (row: PurchaseOrderResponseDto) => {
        const items = row.itemCount ?? row.items?.length ?? 0;
        const urgent = row.type === 'URGENT' ? ' <span class="badge danger">Urgente</span>' : '';
        const typeLabel = row.type !== 'STANDARD' && row.type !== 'URGENT' ? ` · ${PURCHASE_ORDER_TYPE_LABELS[row.type]}` : '';
        return `<span class="cell-title">${escapeHtml(row.supplierData?.name || 'Proveedor sin nombre')}</span>${urgent}` +
          `<span class="cell-sub d-block">${items} ${items === 1 ? 'ítem' : 'ítems'}${typeLabel}</span>`;
      }
    },
    {
      field: 'expectedDeliveryDate',
      header: 'Entrega estimada',
      width: '160px',
      customRender: (row: PurchaseOrderResponseDto) => this.deliveryHtml(row)
    },
    {
      field: 'total',
      header: 'Total',
      width: '130px',
      align: 'right',
      customRender: (row: PurchaseOrderResponseDto) => `<span class="num">${this.formatCurrency(row.total, row.currency)}</span>`
    },
    {
      field: 'receiptPercentage',
      header: 'Recepción',
      width: '160px',
      customRender: (row: PurchaseOrderResponseDto) => this.receiptHtml(row)
    },
    {
      field: 'status',
      header: 'Estado',
      width: '170px',
      customRender: (row: PurchaseOrderResponseDto) =>
        statusBadgeHtml(PURCHASE_ORDER_STATUS_LABELS[row.status] || row.status, PURCHASE_ORDER_STATUS_BADGE[row.status])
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
          command: (row: PurchaseOrderResponseDto) => this.viewPurchaseOrder(row)
        },
        {
          label: 'Eliminar',
          icon: 'delete',
          severity: 'danger',
          tooltip: 'Eliminar borrador',
          command: (row: PurchaseOrderResponseDto) => this.toDelete.set(row),
          visible: (row: PurchaseOrderResponseDto) => row.status === 'DRAFT'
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
    emptyMessage: 'No hay órdenes de compra con este filtro',
    tableStyleClass: 'table-hover'
  });

  /** Panel lateral de creación */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  /** Proveedor preseleccionado al crear desde su ficha (?supplierId=) */
  presetSupplierId: string | null = null;

  constructor(
    private purchaseOrdersService: PurchaseOrdersService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.loadPurchaseOrders();
    this.loadStats();

    // Accesos directos: ?new=1 abre el formulario (?supplierId= lo preselecciona)
    const query = this.route.snapshot.queryParamMap;
    if (query.get('new') === '1') {
      this.presetSupplierId = query.get('supplierId');
      this.createNewPurchaseOrder();
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  /** Trae hasta 100 órdenes; la tabla pagina en el cliente */
  loadPurchaseOrders(): void {
    this.loading.set(true);
    this.error.set(null);

    this.purchaseOrdersService.getPurchaseOrders({
      page: 1,
      limit: ORDERS_LIMIT,
      status: this.status() || undefined
    }).subscribe({
      next: (response) => {
        this.orders.set(response.data || []);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar las órdenes de compra'));
        this.loading.set(false);
      }
    });
  }

  private loadStats(): void {
    this.purchaseOrdersService.getStats().subscribe({
      next: response => {
        const s: any = response.data || {};
        const n = (v: unknown) => Number(v) || 0;
        this.stats.set({
          totalOrders: n(s.totalOrders),
          totalAmount: n(s.totalAmount),
          pendingApproval: n(s.pendingApproval),
          pendingReceipt: n(s.pendingReceipt),
          received: n(s.received),
          cancelled: n(s.cancelled),
          averageOrderAmount: n(s.averageOrderAmount),
        });
      },
      error: () => this.stats.set(null),
    });
  }

  setStatus(status: PurchaseOrderStatus | ''): void {
    this.status.set(status);
    this.loadPurchaseOrders();
  }

  refresh(): void {
    this.loadPurchaseOrders();
    this.loadStats();
  }

  viewPurchaseOrder(purchaseOrder: PurchaseOrderResponseDto): void {
    this.router.navigate(['/purchase-orders', purchaseOrder.id]);
  }

  confirmDelete(): void {
    const order = this.toDelete();
    if (!order || this.deleting()) return;
    this.deleting.set(true);
    this.purchaseOrdersService.deletePurchaseOrder(order.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.toDelete.set(null);
        this.refresh();
      },
      error: (error) => {
        this.deleting.set(false);
        this.toDelete.set(null);
        this.error.set(apiErrorMessage(error, 'Error al eliminar la orden de compra'));
      }
    });
  }

  createNewPurchaseOrder(): void {
    this.formSidebar.visible = true;
  }

  closeForm(): void {
    this.formSidebar.visible = false;
    this.presetSupplierId = null;
  }

  /** Registro creado: se abre su ficha */
  onFormSaved(id: string): void {
    this.closeForm();
    this.router.navigate(['/purchase-orders', id]);
  }

  // ===== CELDAS =====

  /** Días de atraso de una entrega en camino (0 si no está atrasada) */
  private daysLate(order: PurchaseOrderResponseDto): number {
    if (!IN_TRANSIT.includes(order.status) || !order.expectedDeliveryDate) return 0;
    const due = toLocalDate(order.expectedDeliveryDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((today.getTime() - due.getTime()) / 86400000));
  }

  isLate(order: PurchaseOrderResponseDto): boolean {
    return this.daysLate(order) > 0;
  }

  private deliveryHtml(order: PurchaseOrderResponseDto): string {
    if (!order.expectedDeliveryDate) return '—';
    const date = this.formatDate(order.expectedDeliveryDate);
    if (!IN_TRANSIT.includes(order.status)) return date;

    const late = this.daysLate(order);
    if (late > 0) return `${date}<span class="cell-sub d-block pd-out">Atrasada ${late} ${late === 1 ? 'día' : 'días'}</span>`;

    const due = toLocalDate(order.expectedDeliveryDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const left = Math.round((due.getTime() - today.getTime()) / 86400000);
    return `${date}<span class="cell-sub d-block">${left === 0 ? 'Llega hoy' : `En ${left} ${left === 1 ? 'día' : 'días'}`}</span>`;
  }

  private receiptHtml(order: PurchaseOrderResponseDto): string {
    if (!['SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(order.status)) {
      return '<span class="cell-sub">—</span>';
    }
    const pct = Math.min(100, Math.max(0, Math.round(Number(order.receiptPercentage) || 0)));
    const state = pct >= 100 ? 'done' : pct === 0 ? 'empty' : '';
    return `<div class="cell-meter ${state}"><span class="cell-meter-track"><span class="cell-meter-fill pct-${pct}"></span></span>` +
      `<span class="cell-meter-label">${pct}%</span></div>`;
  }

  // ===== UTILIDADES =====

  formatDate(date: Date | string | null | undefined): string {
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
