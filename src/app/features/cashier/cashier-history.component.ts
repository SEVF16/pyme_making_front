import { CommonModule } from '@angular/common';
import { Component, HostListener, OnInit, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule, Printer, RotateCcw, TriangleAlert, X } from 'lucide-angular';
import { POSSalesService } from '../../services/pos/pos-sales.service';
import { POSSaleResponseDto, POSSaleStatus } from '../../interfaces/pos.interfaces';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { printHtml } from '../../shared/utils/print.util';
import { NotificationService } from '../../shared/services/notification.service';
import { CashierStore } from './cashier.store';
import { PAYMENT_METHOD_LABELS, buildReceiptHtml, clp } from './cashier.util';

const STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  [POSSaleStatus.COMPLETED]: { label: 'Completada', tone: 'success' },
  [POSSaleStatus.AWAITING_INVOICE]: { label: 'Procesando', tone: 'warning' },
  [POSSaleStatus.OPEN]: { label: 'Abierta', tone: 'info' },
  [POSSaleStatus.CANCELLED]: { label: 'Anulada', tone: 'neutral' },
  [POSSaleStatus.REFUNDED]: { label: 'Devuelta', tone: 'danger' },
};

/** Ventas del turno: consultar, reimprimir el comprobante y (supervisores) devolver una venta */
@Component({
  selector: 'app-cashier-history',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="caja-overlay" (click)="closed.emit()">
      <div class="caja-modal wide" role="dialog" aria-modal="true" aria-label="Ventas del turno" (click)="$event.stopPropagation()">
        <header class="caja-modal-head">
          <div>
            <strong class="caja-modal-title">Ventas del turno</strong>
            <span class="caja-modal-kicker">{{ sales().length }} {{ sales().length === 1 ? 'venta' : 'ventas' }} · {{ money(soldTotal()) }} vendidos</span>
          </div>
          <button type="button" class="caja-icon-btn" (click)="closed.emit()" aria-label="Cerrar">
            <lucide-angular [img]="CloseIcon" size="18"></lucide-angular>
          </button>
        </header>

        <div class="caja-modal-body flush">
          @if (error()) {
            <div class="caja-alert danger" role="alert"><lucide-angular [img]="AlertIcon" size="16"></lucide-angular><span>{{ error() }}</span></div>
          }

          @if (loading()) {
            <div class="caja-empty compact">Cargando ventas…</div>
          } @else if (!sales().length) {
            <div class="caja-empty compact">Todavía no hay ventas en este turno.</div>
          } @else {
            <table class="caja-table">
              <thead>
                <tr><th>N°</th><th>Hora</th><th>Cliente</th><th>Pago</th><th class="num">Total</th><th>Estado</th><th></th></tr>
              </thead>
              <tbody>
                @for (s of sales(); track s.id) {
                  <tr>
                    <td class="mono">{{ s.saleNumber }}</td>
                    <td>{{ s.saleDate | date: 'HH:mm' }}</td>
                    <td>{{ s.customerData?.name || 'Consumidor final' }}</td>
                    <td>{{ methodLabels[s.paymentMethod] || s.paymentMethod }}</td>
                    <td class="num"><strong>{{ money(s.total) }}</strong></td>
                    <td><span class="caja-pill" [ngClass]="status(s).tone">{{ status(s).label }}</span></td>
                    <td class="actions">
                      <button type="button" class="caja-icon-btn" (click)="reprint(s)" [disabled]="busyId() === s.id" aria-label="Reimprimir comprobante" title="Reimprimir comprobante">
                        <lucide-angular [img]="PrintIcon" size="16"></lucide-angular>
                      </button>
                      @if (store.isSupervisor() && s.status === 'COMPLETED') {
                        <button type="button" class="caja-icon-btn danger" (click)="askRefund(s)" aria-label="Devolver venta" title="Devolver venta">
                          <lucide-angular [img]="RefundIcon" size="16"></lucide-angular>
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
      </div>
    </div>

    @if (refunding(); as sale) {
      <div class="caja-overlay top" (click)="refunding.set(null)">
        <div class="caja-modal" role="alertdialog" aria-modal="true" (click)="$event.stopPropagation()">
          <header class="caja-modal-head">
            <div><strong class="caja-modal-title">¿Devolver la venta {{ sale.saleNumber }}?</strong>
              <span class="caja-modal-kicker">Se descuentan {{ money(sale.total) }} de las ventas del turno</span></div>
          </header>
          <div class="caja-modal-body">
            <label class="caja-label" for="caja-refund-reason">Motivo de la devolución</label>
            <input id="caja-refund-reason" class="caja-input" type="text" maxlength="160" [(ngModel)]="refundReason" autofocus />
          </div>
          <footer class="caja-modal-foot">
            <button type="button" class="caja-btn" (click)="refunding.set(null)" [disabled]="refundBusy()">Cancelar</button>
            <button type="button" class="caja-btn danger lg" (click)="refund(sale)" [disabled]="refundBusy() || !refundReason.trim()">
              {{ refundBusy() ? 'Devolviendo…' : 'Devolver venta' }}
            </button>
          </footer>
        </div>
      </div>
    }
  `,
})
export class CashierHistoryComponent implements OnInit {
  protected readonly store = inject(CashierStore);
  private readonly salesApi = inject(POSSalesService);
  private readonly notifications = inject(NotificationService);

  readonly CloseIcon = X;
  readonly AlertIcon = TriangleAlert;
  readonly PrintIcon = Printer;
  readonly RefundIcon = RotateCcw;
  readonly money = clp;
  readonly methodLabels = PAYMENT_METHOD_LABELS;

  /** Se avisa al cerrar y cuando una devolución cambió los totales de la caja */
  readonly closed = output<void>();
  readonly changed = output<void>();

  readonly sales = signal<POSSaleResponseDto[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly busyId = signal<string | null>(null);

  readonly refunding = signal<POSSaleResponseDto | null>(null);
  refundReason = '';
  readonly refundBusy = signal(false);

  /** Lo vendido: las ventas completadas o en proceso (no las anuladas ni devueltas) */
  readonly soldTotal = computed(() =>
    this.sales()
      .filter(s => s.status === POSSaleStatus.COMPLETED || s.status === POSSaleStatus.AWAITING_INVOICE)
      .reduce((sum, s) => sum + Number(s.total), 0)
  );

  ngOnInit(): void {
    this.load();
  }

  status(sale: POSSaleResponseDto): { label: string; tone: string } {
    return STATUS_LABELS[sale.status] || { label: sale.status, tone: 'neutral' };
  }

  load(): void {
    const sessionId = this.store.session()?.id;
    if (!sessionId) return;

    this.loading.set(true);
    this.error.set(null);
    this.salesApi.list({ sessionId, limit: 100 }).subscribe({
      next: page => {
        // De la más reciente a la más antigua
        this.sales.set([...page.data].sort((a, b) => new Date(b.saleDate).getTime() - new Date(a.saleDate).getTime()));
        this.loading.set(false);
      },
      error: err => {
        this.error.set(apiErrorMessage(err, 'No se pudieron cargar las ventas'));
        this.loading.set(false);
      },
    });
  }

  /** El listado no trae el detalle de los productos: se pide la venta completa para imprimir */
  reprint(sale: POSSaleResponseDto): void {
    this.busyId.set(sale.id);
    this.salesApi.getById(sale.id).subscribe({
      next: full => {
        this.busyId.set(null);
        printHtml(buildReceiptHtml(full, this.store.companyName(), this.store.terminal().name), `Ticket ${full.saleNumber}`);
      },
      error: err => {
        this.busyId.set(null);
        this.error.set(apiErrorMessage(err, 'No se pudo cargar la venta'));
      },
    });
  }

  askRefund(sale: POSSaleResponseDto): void {
    this.refundReason = '';
    this.refunding.set(sale);
  }

  refund(sale: POSSaleResponseDto): void {
    if (this.refundBusy() || !this.refundReason.trim()) return;
    this.refundBusy.set(true);
    this.salesApi.refundSale(sale.id, { reason: this.refundReason.trim() }).subscribe({
      next: () => {
        this.refundBusy.set(false);
        this.refunding.set(null);
        this.notifications.showSuccess(`Venta ${sale.saleNumber} devuelta`);
        this.load();
        this.changed.emit();
      },
      error: err => {
        this.refundBusy.set(false);
        this.refunding.set(null);
        this.error.set(apiErrorMessage(err, 'No se pudo devolver la venta'));
      },
    });
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.refunding()) this.refunding.set(null);
    else this.closed.emit();
  }
}
