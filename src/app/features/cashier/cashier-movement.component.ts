import { CommonModule } from '@angular/common';
import { Component, HostListener, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ArrowDownToLine, ArrowUpFromLine, LucideAngularModule, TriangleAlert, X } from 'lucide-angular';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { NotificationService } from '../../shared/services/notification.service';
import { CashierStore } from './cashier.store';
import { clp } from './cashier.util';

type MovementKind = 'withdrawal' | 'deposit';

const REASONS: Record<MovementKind, string[]> = {
  withdrawal: ['Pago a proveedor', 'Retiro de excedente', 'Gasto menor', 'Vuelto o sencillo'],
  deposit: ['Sencillo para la caja', 'Aporte de efectivo', 'Devolución de retiro'],
};

/** Retiros e ingresos de efectivo durante el turno: quedan registrados y entran en la cuadratura */
@Component({
  selector: 'app-cashier-movement',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="caja-overlay" (click)="closed.emit()">
      <div class="caja-modal" role="dialog" aria-modal="true" aria-label="Movimientos de efectivo" (click)="$event.stopPropagation()">
        <header class="caja-modal-head">
          <div>
            <strong class="caja-modal-title">Movimientos de efectivo</strong>
            <span class="caja-modal-kicker">En caja ahora (esperado): {{ money(store.session()?.expectedClosingCash) }}</span>
          </div>
          <button type="button" class="caja-icon-btn" (click)="closed.emit()" aria-label="Cerrar" [disabled]="busy()">
            <lucide-angular [img]="CloseIcon" size="18"></lucide-angular>
          </button>
        </header>

        <div class="caja-tabs" role="tablist">
          <button type="button" [class.active]="kind() === 'withdrawal'" (click)="setKind('withdrawal')">
            <lucide-angular [img]="OutIcon" size="18"></lucide-angular> Retiro
          </button>
          <button type="button" [class.active]="kind() === 'deposit'" (click)="setKind('deposit')">
            <lucide-angular [img]="InIcon" size="18"></lucide-angular> Ingreso
          </button>
        </div>

        <div class="caja-modal-body">
          <label class="caja-label" for="caja-mv-amount">Monto</label>
          <div class="caja-money-input xl">
            <span>$</span>
            <input id="caja-mv-amount" type="number" min="1" inputmode="numeric" autofocus
              [ngModel]="amount()" (ngModelChange)="amount.set($event === null || $event === '' ? null : +$event)" />
          </div>

          <span class="caja-label">Motivo</span>
          <div class="caja-quick">
            @for (r of reasons(); track r) {
              <button type="button" [class.active]="reason() === r" (click)="reason.set(r)">{{ r }}</button>
            }
          </div>
          <input class="caja-input" type="text" maxlength="120" placeholder="O escribe el motivo" [ngModel]="reason()" (ngModelChange)="reason.set($event)" />

          @if (tooMuch()) {
            <div class="caja-alert danger"><lucide-angular [img]="AlertIcon" size="16"></lucide-angular>
              <span>No puedes retirar más que el efectivo esperado en caja.</span></div>
          }
          @if (error()) {
            <div class="caja-alert danger" role="alert"><lucide-angular [img]="AlertIcon" size="16"></lucide-angular><span>{{ error() }}</span></div>
          }

          @if (movements().length) {
            <span class="caja-label">Movimientos de este turno</span>
            <ul class="caja-movements">
              @for (m of movements(); track m.timestamp) {
                <li>
                  <span class="caja-movement-sign" [class.out]="m.kind === 'withdrawal'">{{ m.kind === 'withdrawal' ? '−' : '+' }}</span>
                  <span class="caja-movement-reason">{{ m.reason }}<small>{{ m.timestamp | date: 'HH:mm' }} · {{ m.authorizedBy }}</small></span>
                  <strong>{{ money(m.amount) }}</strong>
                </li>
              }
            </ul>
          }
        </div>

        <footer class="caja-modal-foot">
          <button type="button" class="caja-btn" (click)="closed.emit()" [disabled]="busy()">Cerrar</button>
          <button type="button" class="caja-btn primary lg" (click)="save()" [disabled]="!valid() || busy()">
            {{ busy() ? 'Guardando…' : kind() === 'withdrawal' ? 'Registrar retiro' : 'Registrar ingreso' }}
          </button>
        </footer>
      </div>
    </div>
  `,
})
export class CashierMovementComponent {
  protected readonly store = inject(CashierStore);
  private readonly notifications = inject(NotificationService);

  readonly CloseIcon = X;
  readonly AlertIcon = TriangleAlert;
  readonly OutIcon = ArrowUpFromLine;
  readonly InIcon = ArrowDownToLine;
  readonly money = clp;

  readonly closed = output<void>();

  readonly kind = signal<MovementKind>('withdrawal');
  readonly amount = signal<number | null>(null);
  readonly reason = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly reasons = computed(() => REASONS[this.kind()]);

  readonly tooMuch = computed(
    () => this.kind() === 'withdrawal' && (this.amount() ?? 0) > Number(this.store.session()?.expectedClosingCash ?? 0)
  );
  readonly valid = computed(() => (this.amount() ?? 0) >= 1 && !this.tooMuch() && this.reason().trim().length > 0);

  /** Retiros e ingresos del turno, del más reciente al más antiguo */
  readonly movements = computed(() => {
    const session = this.store.session();
    const list = [
      ...(session?.cashWithdrawals || []).map(m => ({ ...m, kind: 'withdrawal' as MovementKind })),
      ...(session?.cashDeposits || []).map(m => ({ ...m, kind: 'deposit' as MovementKind })),
    ];
    return list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  });

  setKind(kind: MovementKind): void {
    this.kind.set(kind);
    this.reason.set('');
    this.error.set(null);
  }

  save(): void {
    // `valid` depende de `reason` (campo normal): se revisa aquí también
    if (this.busy() || !(this.amount() && this.reason().trim()) || this.tooMuch()) return;

    const kind = this.kind();
    const amount = this.amount() as number;
    const action$ = kind === 'withdrawal'
      ? this.store.withdraw(amount, this.reason().trim())
      : this.store.deposit(amount, this.reason().trim());

    this.busy.set(true);
    this.error.set(null);
    action$.subscribe({
      next: () => {
        this.busy.set(false);
        this.notifications.showSuccess(kind === 'withdrawal' ? `Retiro de ${clp(amount)} registrado` : `Ingreso de ${clp(amount)} registrado`);
        this.amount.set(null);
        this.reason.set('');
      },
      error: err => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo registrar el movimiento'));
      },
    });
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.busy()) this.closed.emit();
  }
}
