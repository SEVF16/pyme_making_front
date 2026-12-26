import { CommonModule } from '@angular/common';
import { Component, HostListener, OnInit, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Banknote, CreditCard, Landmark, LucideAngularModule, Shuffle, TriangleAlert, X } from 'lucide-angular';
import { PaymentDetails, POSPaymentMethod } from '../../interfaces/pos.interfaces';
import { clp } from './cashier.util';

/** Lo que el cajero cobró: el método y los montos, listos para crear la venta */
export interface PaymentResult {
  method: POSPaymentMethod;
  amountReceived: number;
  paymentDetails?: PaymentDetails;
  reference?: string;
}

/** Diálogo de cobro: efectivo con vuelto, tarjeta, transferencia o pago mixto */
@Component({
  selector: 'app-cashier-payment',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="caja-overlay" (click)="cancelled.emit()">
      <div class="caja-modal" role="dialog" aria-modal="true" aria-label="Cobrar venta" (click)="$event.stopPropagation()">
        <header class="caja-modal-head">
          <div>
            <span class="caja-modal-kicker">Total a cobrar</span>
            <strong class="caja-modal-total">{{ money(total()) }}</strong>
          </div>
          <button type="button" class="caja-icon-btn" (click)="cancelled.emit()" aria-label="Cerrar" [disabled]="busy()">
            <lucide-angular [img]="CloseIcon" size="18"></lucide-angular>
          </button>
        </header>

        <div class="caja-tabs" role="tablist">
          @for (m of methods; track m.value) {
            <button type="button" role="tab" [class.active]="method() === m.value" (click)="setMethod(m.value)" [disabled]="busy()">
              <lucide-angular [img]="m.icon" size="18"></lucide-angular> {{ m.label }}
            </button>
          }
        </div>

        <div class="caja-modal-body">
          @switch (method()) {
            @case ('CASH') {
              <label class="caja-label" for="caja-received">Efectivo recibido</label>
              <div class="caja-money-input xl">
                <span>$</span>
                <input id="caja-received" type="number" min="0" inputmode="numeric" autofocus
                  [ngModel]="received()" (ngModelChange)="received.set($event === null || $event === '' ? null : +$event)"
                  (focus)="$any($event.target).select()" />
              </div>
              <div class="caja-quick">
                @for (amount of quickAmounts(); track amount) {
                  <button type="button" (click)="received.set(amount)">{{ amount === total() ? 'Exacto' : money(amount) }}</button>
                }
              </div>
              <div class="caja-result" [class.ok]="cashOk()" [class.pending]="!cashOk()">
                @if (cashOk()) {
                  <span>Vuelto</span><strong>{{ money(cashChange()) }}</strong>
                } @else {
                  <span>Falta</span><strong>{{ money(cashMissing()) }}</strong>
                }
              </div>
            }
            @case ('CARD') {
              <p class="caja-hint">Cobra {{ money(total()) }} en el POS de tarjetas y registra el comprobante.</p>
              <label class="caja-label" for="caja-ref-card">N° de operación o últimos 4 dígitos (opcional)</label>
              <input id="caja-ref-card" class="caja-input" type="text" [(ngModel)]="reference" maxlength="40" />
            }
            @case ('TRANSFER') {
              <p class="caja-hint">Confirma que la transferencia de {{ money(total()) }} ya llegó a tu cuenta.</p>
              <label class="caja-label" for="caja-ref-transfer">N° de comprobante (opcional)</label>
              <input id="caja-ref-transfer" class="caja-input" type="text" [(ngModel)]="reference" maxlength="40" />
            }
            @case ('MULTIPLE') {
              <div class="caja-split">
                <label>Tarjeta
                  <div class="caja-money-input"><span>$</span>
                    <input type="number" min="0" inputmode="numeric" [ngModel]="cardAmount()" (ngModelChange)="cardAmount.set(+$event || 0)" (focus)="$any($event.target).select()" /></div>
                </label>
                <label>Transferencia
                  <div class="caja-money-input"><span>$</span>
                    <input type="number" min="0" inputmode="numeric" [ngModel]="transferAmount()" (ngModelChange)="transferAmount.set(+$event || 0)" (focus)="$any($event.target).select()" /></div>
                </label>
                <label>Efectivo recibido
                  <div class="caja-money-input"><span>$</span>
                    <input type="number" min="0" inputmode="numeric" [ngModel]="cashAmount()" (ngModelChange)="cashAmount.set(+$event || 0)" (focus)="$any($event.target).select()" /></div>
                </label>
              </div>
              <div class="caja-quick">
                <button type="button" (click)="cashAmount.set(remainingForCash())">Resto en efectivo ({{ money(remainingForCash()) }})</button>
              </div>
              @if (nonCashTooHigh()) {
                <div class="caja-alert danger"><lucide-angular [img]="AlertIcon" size="16"></lucide-angular>
                  <span>Tarjeta y transferencia no pueden superar el total.</span></div>
              }
              <div class="caja-result" [class.ok]="mixedOk()" [class.pending]="!mixedOk()">
                @if (mixedOk()) {
                  <span>Vuelto</span><strong>{{ money(mixedChange()) }}</strong>
                } @else {
                  <span>Falta</span><strong>{{ money(mixedMissing()) }}</strong>
                }
              </div>
            }
          }

          @if (error()) {
            <div class="caja-alert danger" role="alert"><lucide-angular [img]="AlertIcon" size="16"></lucide-angular><span>{{ error() }}</span></div>
          }
        </div>

        <footer class="caja-modal-foot">
          <button type="button" class="caja-btn" (click)="cancelled.emit()" [disabled]="busy()">Volver</button>
          <button type="button" class="caja-btn primary lg" (click)="confirm()" [disabled]="!valid() || busy()">
            {{ busy() ? 'Registrando…' : 'Confirmar pago' }}
          </button>
        </footer>
      </div>
    </div>
  `,
})
export class CashierPaymentComponent implements OnInit {
  readonly CloseIcon = X;
  readonly AlertIcon = TriangleAlert;
  readonly money = clp;

  readonly total = input.required<number>();
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly confirmed = output<PaymentResult>();
  readonly cancelled = output<void>();

  readonly methods: { value: POSPaymentMethod; label: string; icon: any }[] = [
    { value: POSPaymentMethod.CASH, label: 'Efectivo', icon: Banknote },
    { value: POSPaymentMethod.CARD, label: 'Tarjeta', icon: CreditCard },
    { value: POSPaymentMethod.TRANSFER, label: 'Transferencia', icon: Landmark },
    { value: POSPaymentMethod.MULTIPLE, label: 'Mixto', icon: Shuffle },
  ];

  readonly method = signal<POSPaymentMethod>(POSPaymentMethod.CASH);
  readonly received = signal<number | null>(null);
  reference = '';

  // Pago mixto
  readonly cardAmount = signal(0);
  readonly transferAmount = signal(0);
  readonly cashAmount = signal(0);

  // ---- Efectivo
  readonly cashOk = computed(() => (this.received() ?? 0) >= this.total());
  readonly cashChange = computed(() => Math.max(0, (this.received() ?? 0) - this.total()));
  readonly cashMissing = computed(() => Math.max(0, this.total() - (this.received() ?? 0)));

  /** Exacto y los billetes que lo cubren: $1.000, $5.000, $10.000, $20.000 */
  readonly quickAmounts = computed(() => {
    const total = this.total();
    const options = new Set<number>([total]);
    [1000, 5000, 10000, 20000].forEach(step => options.add(Math.ceil(total / step) * step));
    return [...options].filter(v => v >= total).sort((a, b) => a - b).slice(0, 5);
  });

  // ---- Mixto
  readonly nonCash = computed(() => this.cardAmount() + this.transferAmount());
  readonly nonCashTooHigh = computed(() => this.nonCash() > this.total());
  readonly remainingForCash = computed(() => Math.max(0, this.total() - this.nonCash()));
  readonly mixedPaid = computed(() => this.nonCash() + this.cashAmount());
  readonly mixedOk = computed(() => !this.nonCashTooHigh() && this.mixedPaid() >= this.total());
  readonly mixedChange = computed(() => Math.max(0, this.mixedPaid() - this.total()));
  readonly mixedMissing = computed(() => Math.max(0, this.total() - this.mixedPaid()));

  readonly valid = computed(() => {
    switch (this.method()) {
      case POSPaymentMethod.CASH: return this.cashOk();
      case POSPaymentMethod.MULTIPLE: return this.mixedOk() && this.mixedPaid() > 0;
      default: return true;
    }
  });

  ngOnInit(): void {
    // Por defecto el efectivo recibido es el exacto: el cajero lo ajusta si le dan más
    this.received.set(this.total());
  }

  setMethod(method: POSPaymentMethod): void {
    this.method.set(method);
    this.reference = '';
    if (method === POSPaymentMethod.MULTIPLE && this.mixedPaid() === 0) {
      this.cashAmount.set(this.total());
    }
  }

  confirm(): void {
    if (!this.valid() || this.busy()) return;
    const total = this.total();
    const reference = this.reference.trim() || undefined;

    switch (this.method()) {
      case POSPaymentMethod.CASH:
        this.confirmed.emit({ method: POSPaymentMethod.CASH, amountReceived: this.received() ?? total });
        break;
      case POSPaymentMethod.MULTIPLE:
        this.confirmed.emit({
          method: POSPaymentMethod.MULTIPLE,
          amountReceived: this.mixedPaid(),
          paymentDetails: {
            cash: this.cashAmount() || undefined,
            card: this.cardAmount() || undefined,
            transfer: this.transferAmount() || undefined,
          },
        });
        break;
      default:
        this.confirmed.emit({ method: this.method(), amountReceived: total, reference });
    }
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !this.busy()) this.cancelled.emit();
    if (event.key === 'Enter' && this.valid() && !this.busy() && (event.target as HTMLElement)?.tagName !== 'TEXTAREA') {
      event.preventDefault();
      this.confirm();
    }
  }
}
