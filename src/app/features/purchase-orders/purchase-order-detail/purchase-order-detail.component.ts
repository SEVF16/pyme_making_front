// purchase-order-detail.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { Observable, concat, toArray } from 'rxjs';
import { PurchaseOrdersService } from '../../../services/purchase-orders/purchase-orders.service';
import { PaymentsService } from '../../../services/payments/payments.service';
import { AuthService } from '../../../services/auth.service';
import {
  PurchaseOrderResponseDto,
  PurchaseOrderItemResponseDto,
  PURCHASE_ORDER_STATUS_LABELS,
  PURCHASE_ORDER_TYPE_LABELS
} from '../../../interfaces/purchase-order.interfaces';
import {
  PaymentResponseDto,
  PAYMENT_STATUS_LABELS,
  PAYMENT_METHOD_LABELS
} from '../../../interfaces/payment.interfaces';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import {
  ArrowLeft,
  Ban,
  ChevronRight,
  CircleCheck,
  CreditCard,
  Edit,
  PackageCheck,
  Send,
  ShoppingCart,
  Trash2,
  Truck,
  TriangleAlert,
  LucideAngularModule
} from 'lucide-angular';
import { toLocalDate } from '../../../shared/utils/date.util';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { PAYMENT_STATUS_BADGE, PURCHASE_ORDER_STATUS_BADGE } from '../../../shared/utils/status-badges';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { PurchaseOrderFormComponent } from '../purchase-order-form/purchase-order-form.component';

type OrderAction = 'submit' | 'approve' | 'send' | 'cancel' | 'delete' | 'receiveAll';

interface ActionDialog {
  title: string;
  message: string;
  confirmText: string;
  variant: 'primary' | 'danger';
  tone: 'primary' | 'warning' | 'danger';
}

interface TimelineStep {
  title: string;
  date: Date | string | null;
  state: 'done' | 'success' | 'danger' | 'pending';
}

@Component({
  selector: 'app-purchase-order-detail',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    PurchaseOrderFormComponent
  ],
  templateUrl: './purchase-order-detail.component.html',
  styleUrl: './purchase-order-detail.component.scss'
})
export class PurchaseOrderDetailComponent implements OnInit {
  readonly ArrowLeftIcon = ArrowLeft;
  readonly OrderIcon = ShoppingCart;
  readonly EditIcon = Edit;
  readonly TrashIcon = Trash2;
  readonly SendIcon = Send;
  readonly ApproveIcon = CircleCheck;
  readonly CancelIcon = Ban;
  readonly ReceiveIcon = PackageCheck;
  readonly TruckIcon = Truck;
  readonly PaymentIcon = CreditCard;
  readonly AlertIcon = TriangleAlert;
  readonly ChevronIcon = ChevronRight;

  readonly statusBadge = PURCHASE_ORDER_STATUS_BADGE;
  readonly paymentStatusBadge = PAYMENT_STATUS_BADGE;
  readonly paymentStatusLabels = PAYMENT_STATUS_LABELS as Record<string, string>;
  readonly paymentMethodLabels = PAYMENT_METHOD_LABELS as Record<string, string>;

  purchaseOrder = signal<PurchaseOrderResponseDto | null>(null);
  loading = signal<boolean>(false);
  error = signal<string | null>(null);

  /** Pagos a proveedor registrados contra esta orden */
  readonly payments = signal<PaymentResponseDto[]>([]);

  /** Diálogos de confirmación (reemplazan confirm/prompt/alert del navegador) */
  readonly pendingAction = signal<OrderAction | null>(null);
  readonly busy = signal(false);
  readonly actionError = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  /** Recepción de un ítem: cuánto llegó */
  readonly receivingItem = signal<PurchaseOrderItemResponseDto | null>(null);
  receiveQuantity: number | null = null;
  receiveNotes = '';

  readonly dialogs: Record<OrderAction, ActionDialog> = {
    submit: {
      title: '¿Enviar la orden a aprobación?',
      message: 'Queda pendiente de aprobación y ya no se podrá editar.',
      confirmText: 'Enviar a aprobación', variant: 'primary', tone: 'primary'
    },
    approve: {
      title: '¿Aprobar la orden?',
      message: 'Queda aprobada y lista para enviarse al proveedor.',
      confirmText: 'Aprobar', variant: 'primary', tone: 'primary'
    },
    send: {
      title: '¿Marcar la orden como enviada?',
      message: 'Queda registrada como enviada al proveedor. Desde ahí podrás ir registrando lo que llega.',
      confirmText: 'Marcar como enviada', variant: 'primary', tone: 'primary'
    },
    cancel: {
      title: '¿Cancelar la orden?',
      message: 'Queda anulada y no admite más acciones. Si ya tiene recepciones registradas no se puede cancelar.',
      confirmText: 'Cancelar orden', variant: 'danger', tone: 'warning'
    },
    delete: {
      title: '¿Eliminar la orden?',
      message: 'Es un borrador: se elimina junto con sus ítems. Esta acción no se puede deshacer.',
      confirmText: 'Eliminar', variant: 'danger', tone: 'danger'
    },
    receiveAll: {
      title: '¿Registrar todo lo pendiente como recibido?',
      message: 'Se registra como recibida la cantidad pendiente de cada ítem y la orden pasa a "Recibida".',
      confirmText: 'Registrar recepción', variant: 'primary', tone: 'primary'
    },
  };

  readonly dialog = computed(() => {
    const action = this.pendingAction();
    return action ? this.dialogs[action] : null;
  });

  // ===== Datos derivados =====

  readonly orderedUnits = computed(() =>
    (this.purchaseOrder()?.items || []).reduce((sum, i) => sum + (Number(i.quantity) || 0), 0)
  );
  readonly receivedUnits = computed(() =>
    (this.purchaseOrder()?.items || []).reduce((sum, i) => sum + (Number(i.receivedQuantity) || 0), 0)
  );
  readonly pendingUnits = computed(() => Math.max(0, this.orderedUnits() - this.receivedUnits()));
  readonly receiptPercent = computed(() => {
    const ordered = this.orderedUnits();
    return ordered > 0 ? Math.min(100, Math.round((this.receivedUnits() / ordered) * 100)) : 0;
  });

  /** Pagado = pagos completados; saldo = lo que falta de la orden */
  readonly paidAmount = computed(() =>
    this.payments().filter(p => p.status === 'COMPLETED').reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
  );
  readonly balance = computed(() => Math.max(0, (Number(this.purchaseOrder()?.total) || 0) - this.paidAmount()));

  /** Días de atraso de una entrega en camino (0 si va al día) */
  readonly lateDays = computed(() => {
    const po = this.purchaseOrder();
    if (!po?.expectedDeliveryDate || !['SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED'].includes(po.status)) return 0;
    return Math.max(0, this.diffDays(po.expectedDeliveryDate));
  });

  /** Días que faltan para la entrega (negativo si ya pasó); null si no aplica */
  readonly daysToDelivery = computed(() => {
    const po = this.purchaseOrder();
    if (!po?.expectedDeliveryDate) return null;
    return -this.diffDays(po.expectedDeliveryDate);
  });

  readonly timeline = computed<TimelineStep[]>(() => {
    const po = this.purchaseOrder();
    if (!po) return [];
    const steps: TimelineStep[] = [
      { title: 'Orden creada', date: po.orderDate || po.createdAt, state: 'done' },
      { title: 'Aprobada', date: po.approvedDate || null, state: po.approvedDate ? 'done' : 'pending' },
      { title: 'Enviada al proveedor', date: po.sentDate || null, state: po.sentDate ? 'done' : 'pending' },
    ];
    if (po.status === 'CANCELLED') {
      return steps.filter(s => s.state === 'done').concat({ title: 'Cancelada', date: po.updatedAt, state: 'danger' });
    }
    steps.push({ title: 'Recibida completa', date: po.receivedDate || null, state: po.receivedDate ? 'success' : 'pending' });
    return steps;
  });

  /** Panel lateral de edición */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  constructor(
    private purchaseOrdersService: PurchaseOrdersService,
    private paymentsService: PaymentsService,
    private authService: AuthService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.loadPurchaseOrder(id);
    }
  }

  loadPurchaseOrder(id: string): void {
    this.loading.set(true);
    this.error.set(null);

    this.purchaseOrdersService.getPurchaseOrderById(id).subscribe({
      next: (response) => {
        this.purchaseOrder.set(response.data);
        this.loading.set(false);
        this.loadPayments(id);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar la orden de compra'));
        this.loading.set(false);
      }
    });
  }

  private loadPayments(orderId: string): void {
    this.paymentsService.getPaymentsByPurchaseOrder(orderId).subscribe({
      next: response => this.payments.set(response.data || []),
      error: () => this.payments.set([]),
    });
  }

  goBack(): void {
    this.router.navigate(['/purchase-orders']);
  }

  // ===== EDICIÓN =====

  editPurchaseOrder(): void {
    if (this.purchaseOrder()) {
      this.formSidebar.visible = true;
    }
  }

  closeForm(): void {
    this.formSidebar.visible = false;
  }

  onFormSaved(id: string): void {
    this.closeForm();
    this.loadPurchaseOrder(id);
  }

  // ===== ACCIONES DE FLUJO =====

  ask(action: OrderAction): void {
    this.actionError.set(null);
    this.notice.set(null);
    this.pendingAction.set(action);
  }

  closeDialog(): void {
    if (!this.busy()) this.pendingAction.set(null);
  }

  confirmAction(): void {
    const po = this.purchaseOrder();
    const action = this.pendingAction();
    if (!po || !action || this.busy()) return;

    const user = this.authService.currentUser;
    const calls: Record<OrderAction, () => Observable<unknown>> = {
      submit: () => this.purchaseOrdersService.submitForApproval(po.id),
      approve: () => this.purchaseOrdersService.approvePurchaseOrder(po.id, { approvedBy: user?.id }),
      send: () => this.purchaseOrdersService.sendToSupplier(po.id),
      cancel: () => this.purchaseOrdersService.cancelPurchaseOrder(po.id),
      delete: () => this.purchaseOrdersService.deletePurchaseOrder(po.id),
      // La API recibe un ítem por llamada: se encadenan una tras otra
      receiveAll: () => concat(
        ...po.items
          .filter(i => Number(i.pendingQuantity) > 0)
          .map(i => this.purchaseOrdersService.receiveItems(po.id, { itemId: i.id, quantity: Number(i.pendingQuantity) }))
      ).pipe(toArray()),
    };

    this.busy.set(true);
    calls[action]().subscribe({
      next: () => {
        this.busy.set(false);
        this.pendingAction.set(null);
        if (action === 'delete') {
          this.router.navigate(['/purchase-orders']);
          return;
        }
        this.loadPurchaseOrder(po.id);
      },
      error: (error) => {
        this.busy.set(false);
        this.pendingAction.set(null);
        this.actionError.set(apiErrorMessage(error, 'No se pudo completar la acción'));
        this.loadPurchaseOrder(po.id);
      }
    });
  }

  // ===== RECEPCIÓN POR ÍTEM =====

  openReceive(item: PurchaseOrderItemResponseDto): void {
    this.actionError.set(null);
    this.receiveQuantity = Number(item.pendingQuantity);
    this.receiveNotes = '';
    this.receivingItem.set(item);
  }

  closeReceive(): void {
    if (!this.busy()) this.receivingItem.set(null);
  }

  /** Cantidad válida: mayor a 0 y sin pasar de lo pendiente */
  get receiveError(): string | null {
    const item = this.receivingItem();
    const qty = Number(this.receiveQuantity);
    if (!item) return null;
    if (!qty || qty <= 0) return 'Ingresa una cantidad mayor a 0.';
    if (qty > Number(item.pendingQuantity)) return `Solo quedan ${Number(item.pendingQuantity)} por recibir.`;
    return null;
  }

  confirmReceive(): void {
    const po = this.purchaseOrder();
    const item = this.receivingItem();
    if (!po || !item || this.busy() || this.receiveError) return;

    this.busy.set(true);
    this.purchaseOrdersService.receiveItems(po.id, {
      itemId: item.id,
      quantity: Number(this.receiveQuantity),
      notes: this.receiveNotes.trim() || undefined,
    }).subscribe({
      next: () => {
        this.busy.set(false);
        this.receivingItem.set(null);
        this.loadPurchaseOrder(po.id);
      },
      error: (error) => {
        this.busy.set(false);
        this.receivingItem.set(null);
        this.actionError.set(apiErrorMessage(error, 'No se pudo registrar la recepción'));
      }
    });
  }

  // ===== ENLACES =====

  openSupplier(): void {
    const id = this.purchaseOrder()?.supplierId;
    if (id) this.router.navigate(['/suppliers', id]);
  }

  openPayment(payment: PaymentResponseDto): void {
    this.router.navigate(['/payments', payment.id]);
  }

  /** Abre el formulario de pago con esta orden y su saldo ya cargados */
  registerPayment(): void {
    const po = this.purchaseOrder();
    if (po) this.router.navigate(['/payments'], { queryParams: { new: '1', purchaseOrderId: po.id, amount: this.balance() } });
  }

  /** Se puede pagar una orden ya aprobada que aún tenga saldo */
  canRegisterPayment(): boolean {
    const status = this.purchaseOrder()?.status;
    return !!status && ['APPROVED', 'SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(status) && this.balance() > 0;
  }

  // ===== UTILIDADES =====

  /** Días entre hoy y una fecha (positivo si la fecha ya pasó) */
  private diffDays(date: Date | string): number {
    const due = toLocalDate(date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((today.getTime() - due.getTime()) / 86400000);
  }

  getStatusLabel(status: string): string {
    return PURCHASE_ORDER_STATUS_LABELS[status as keyof typeof PURCHASE_ORDER_STATUS_LABELS] || status;
  }

  getTypeLabel(type: string): string {
    return PURCHASE_ORDER_TYPE_LABELS[type as keyof typeof PURCHASE_ORDER_TYPE_LABELS] || type;
  }

  itemPercent(item: PurchaseOrderItemResponseDto): number {
    const qty = Number(item.quantity) || 0;
    return qty > 0 ? Math.min(100, Math.round(((Number(item.receivedQuantity) || 0) / qty) * 100)) : 0;
  }

  formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    return toLocalDate(date).toLocaleDateString('es-CL', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  formatCurrency(amount: number | string | null | undefined, currency?: string): string {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: currency || this.purchaseOrder()?.currency || 'CLP',
      minimumFractionDigits: 0
    }).format(Number(amount) || 0);
  }
}
