import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import {
  ArrowLeft, Building2, ChevronRight, Globe, Mail, MapPin, Pencil, Phone, Plus, TriangleAlert, Truck, LucideAngularModule,
} from 'lucide-angular';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { SupplierFormComponent } from '../supplier-form/supplier-form.component';
import { SuppliersService } from '../../../services/suppliers/suppliers.service';
import { PurchaseOrdersService } from '../../../services/purchase-orders/purchase-orders.service';
import {
  ICreateSupplierDto, ISupplier, SUPPLIER_BUSINESS_TYPE_LABELS, SUPPLIER_STATUS_LABELS,
} from '../../../interfaces/suppliers/suppliers.interfaces';
import {
  PURCHASE_ORDER_STATUS_LABELS, PurchaseOrderResponseDto,
} from '../../../interfaces/purchase-order.interfaces';
import { DataChangeEvent } from '../../../shared/interfaces/data-change-event.interface';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { toLocalDate } from '../../../shared/utils/date.util';
import { PURCHASE_ORDER_STATUS_BADGE } from '../../../shared/utils/status-badges';

const PAYMENT_TERM_LABELS: Record<string, string> = {
  NET: 'Neto',
  END_OF_MONTH: 'Fin de mes',
  IMMEDIATE: 'Contado',
  ADVANCE: 'Anticipado',
};

/**
 * Ficha de proveedor: datos de contacto, condiciones comerciales y órdenes de compra.
 * La edición se hace en un panel lateral dentro de la ficha.
 */
@Component({
  selector: 'app-supplier-detail',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, ToastModule, ButtonLibComponent, SidebarViewComponent, SupplierFormComponent],
  providers: [MessageService],
  templateUrl: './supplier-detail.component.html',
})
export class SupplierDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly suppliersService = inject(SuppliersService);
  private readonly purchaseOrdersService = inject(PurchaseOrdersService);
  private readonly messageService = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  readonly BackIcon = ArrowLeft;
  readonly SupplierIcon = Building2;
  readonly EditIcon = Pencil;
  readonly PlusIcon = Plus;
  readonly MailIcon = Mail;
  readonly PhoneIcon = Phone;
  readonly WebIcon = Globe;
  readonly MapIcon = MapPin;
  readonly TruckIcon = Truck;
  readonly AlertIcon = TriangleAlert;
  readonly ChevronIcon = ChevronRight;

  readonly statusLabels = SUPPLIER_STATUS_LABELS as Record<string, string>;
  readonly typeLabels = SUPPLIER_BUSINESS_TYPE_LABELS as Record<string, string>;
  readonly poStatusLabels = PURCHASE_ORDER_STATUS_LABELS as Record<string, string>;
  readonly poStatusBadge = PURCHASE_ORDER_STATUS_BADGE;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly supplier = signal<ISupplier | null>(null);
  readonly orders = signal<PurchaseOrderResponseDto[]>([]);
  readonly ordersLoading = signal(false);

  // ===== Edición =====
  readonly editSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };
  readonly editing = signal<ISupplier | null>(null);
  readonly formValid = signal(false);
  readonly saving = signal(false);
  private pendingDto: ICreateSupplierDto | null = null;

  // ===== Indicadores =====
  readonly activeOrders = computed(() => this.orders().filter(o => o.status !== 'CANCELLED'));
  readonly totalPurchased = computed(() => this.activeOrders().reduce((sum, o) => sum + (Number(o.total) || 0), 0));
  readonly openOrders = computed(() =>
    this.orders().filter(o => !['RECEIVED', 'CANCELLED'].includes(o.status)).length
  );
  /** Orden más reciente (sin canceladas) */
  readonly lastOrder = computed(() => {
    const dated = this.activeOrders()
      .map(o => ({ order: o, date: toLocalDate((o.orderDate || o.createdAt) as any) }))
      .filter(x => !isNaN(x.date.getTime()))
      .sort((a, b) => b.date.getTime() - a.date.getTime());
    return dated.length ? dated[0] : null;
  });

  /** Órdenes en camino cuya entrega ya debió llegar */
  readonly lateOrders = computed(() => this.orders().filter(o => this.isLate(o)).length);

  readonly paymentTermsLabel = computed(() => {
    const terms = this.supplier()?.paymentTerms;
    if (!terms) return null;
    if (terms.type === 'IMMEDIATE') return 'Contado';
    const type = PAYMENT_TERM_LABELS[terms.type] || terms.type;
    return `${type} ${terms.days} días`;
  });
  readonly addressLine = computed(() => {
    const s = this.supplier();
    return s ? [s.address, s.city, s.region].filter(Boolean).join(', ') : '';
  });
  readonly additionalEntries = computed(() =>
    Object.entries(this.supplier()?.additionalInfo || {}).filter(([, v]) => v !== null && v !== undefined && v !== '')
  );

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const id = params.get('id');
      if (id) this.load(id);
    });
  }

  load(id: string = this.supplier()?.id || this.route.snapshot.paramMap.get('id') || ''): void {
    if (!id) return;
    this.loading.set(true);
    this.error.set(null);
    this.suppliersService.getSupplierById(id).subscribe({
      next: response => {
        this.supplier.set(response.data);
        this.loading.set(false);
        this.loadOrders(id);
      },
      error: err => {
        this.loading.set(false);
        this.supplier.set(null);
        this.error.set(err?.status === 404 ? 'El proveedor no existe o fue eliminado.' : apiErrorMessage(err, 'No se pudo cargar el proveedor.'));
      },
    });
  }

  private loadOrders(supplierId: string): void {
    this.ordersLoading.set(true);
    this.purchaseOrdersService.getPurchaseOrders({ supplierId, limit: 50 } as any)
      .pipe(catchError(() => of({ data: [] } as any)))
      .subscribe(response => {
        const orders = ((response?.data || []) as PurchaseOrderResponseDto[])
          .filter(o => o.supplierId === supplierId)
          .sort((a, b) => toLocalDate(b.createdAt as any).getTime() - toLocalDate(a.createdAt as any).getTime());
        this.orders.set(orders);
        this.ordersLoading.set(false);
      });
  }

  // ===== Navegación =====
  back(): void {
    this.router.navigate(['/suppliers']);
  }

  openOrder(order: PurchaseOrderResponseDto): void {
    this.router.navigate(['/purchase-orders', order.id]);
  }

  newOrder(): void {
    const id = this.supplier()?.id;
    this.router.navigate(['/purchase-orders'], { queryParams: { new: '1', ...(id ? { supplierId: id } : {}) } });
  }

  // ===== Edición =====
  edit(): void {
    const supplier = this.supplier();
    if (!supplier) return;
    this.pendingDto = null;
    this.formValid.set(false);
    this.editing.set({ ...supplier });
    this.editSidebar.visible = true;
  }

  closeEditor(): void {
    this.editSidebar.visible = false;
    this.editing.set(null);
    this.pendingDto = null;
  }

  onSupplierChange(event: DataChangeEvent<ICreateSupplierDto>): void {
    this.pendingDto = event.data;
    this.formValid.set(event.isValid);
  }

  save(): void {
    const id = this.supplier()?.id;
    if (!id || !this.pendingDto || !this.formValid() || this.saving()) return;
    this.saving.set(true);
    const { rut, companyId, ...updateDto } = this.pendingDto;
    this.suppliersService.updateSupplier(id, updateDto).subscribe({
      next: () => {
        this.saving.set(false);
        this.closeEditor();
        this.messageService.add({ severity: 'success', summary: 'Proveedor actualizado', detail: 'Los cambios se guardaron.' });
        this.load(id);
      },
      error: err => {
        this.saving.set(false);
        this.messageService.add({ severity: 'error', summary: 'No se pudo guardar', detail: apiErrorMessage(err, 'Error al guardar el proveedor') });
      },
    });
  }

  // ===== Órdenes =====

  isLate(order: PurchaseOrderResponseDto): boolean {
    if (!['SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED'].includes(order.status) || !order.expectedDeliveryDate) return false;
    const due = toLocalDate(order.expectedDeliveryDate as any);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return due.getTime() < today.getTime();
  }

  receiptPercent(order: PurchaseOrderResponseDto): number {
    return Math.min(100, Math.max(0, Math.round(Number(order.receiptPercentage) || 0)));
  }

  showReceipt(order: PurchaseOrderResponseDto): boolean {
    return ['SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(order.status);
  }

  /** Días desde una fecha hasta hoy */
  daysAgo(date: Date | string): number {
    const d = toLocalDate(date as any);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((today.getTime() - d.getTime()) / 86400000));
  }

  /** Cinco posiciones para dibujar la calificación */
  stars(rating: number | null | undefined): boolean[] {
    const filled = Math.round(Math.min(5, Math.max(0, Number(rating) || 0)));
    return [1, 2, 3, 4, 5].map(i => i <= filled);
  }

  // ===== Formato =====
  formatCurrency(value: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(value) || 0);
  }

  formatDate(value: string | Date | null | undefined): string {
    const date = toLocalDate(value as any);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  }

  infoLabel(key: string): string {
    return key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
  }
}
