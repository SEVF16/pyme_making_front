import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ArrowLeft, LockKeyhole, LucideAngularModule, Printer, TriangleAlert } from 'lucide-angular';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { printHtml } from '../../shared/utils/print.util';
import { CashierStore } from './cashier.store';
import { CashierCashCounterComponent } from './cashier-cash-counter.component';
import { buildSessionReportHtml, clp, countTotal, describeCount } from './cashier.util';

/**
 * Cuadratura de caja: resumen del turno + arqueo del efectivo (conteo de billetes y monedas)
 * contra lo que el sistema espera. Se puede usar a mitad del turno (solo mira) o para cerrar.
 */
@Component({
  selector: 'app-cashier-closing',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, CashierCashCounterComponent],
  template: `
    @if (store.session(); as s) {
      <div class="caja-closing">
        <header class="caja-closing-head">
          <button type="button" class="caja-btn" (click)="back.emit()">
            <lucide-angular [img]="BackIcon" size="16"></lucide-angular> Volver a vender
          </button>
          <div class="caja-closing-title">
            <h1>Cuadratura de caja</h1>
            <p>{{ s.posTerminalName }} · sesión {{ s.sessionNumber }} · abierta {{ s.openedAt | date: "dd/MM HH:mm" }} por {{ s.openedByName }}</p>
          </div>
          <button type="button" class="caja-btn" (click)="print()">
            <lucide-angular [img]="PrintIcon" size="16"></lucide-angular> Imprimir arqueo
          </button>
        </header>

        <div class="caja-closing-grid">
          <!-- ===== Resumen del turno ===== -->
          <section class="caja-card">
            <h2>Resumen del turno</h2>

            <div class="caja-big-stat">
              <span>Total vendido</span>
              <strong>{{ money(s.totalSales) }}</strong>
              <small>{{ s.transactionCount }} {{ s.transactionCount === 1 ? 'venta' : 'ventas' }}
                @if (s.cancelledSalesCount) { · {{ s.cancelledSalesCount }} anuladas }
                @if (s.refundCount) { · {{ s.refundCount }} devueltas }</small>
            </div>

            <h3>Por medio de pago</h3>
            <dl class="caja-dl">
              <div><dt>Efectivo</dt><dd>{{ money(s.totalCashSales) }}</dd></div>
              <div><dt>Tarjeta</dt><dd>{{ money(s.totalCardSales) }}</dd></div>
              <div><dt>Transferencia</dt><dd>{{ money(s.totalTransferSales) }}</dd></div>
              <div><dt>Otros</dt><dd>{{ money(s.totalOtherSales) }}</dd></div>
            </dl>

            <h3>Efectivo en caja</h3>
            <dl class="caja-dl">
              <div><dt>Efectivo inicial</dt><dd>{{ money(s.openingCash) }}</dd></div>
              <div><dt>+ Ventas en efectivo</dt><dd>{{ money(s.totalCashSales) }}</dd></div>
              <div><dt>+ Ingresos ({{ s.cashDeposits?.length || 0 }})</dt><dd>{{ money(deposits()) }}</dd></div>
              <div><dt>− Retiros ({{ s.cashWithdrawals?.length || 0 }})</dt><dd>{{ money(withdrawals()) }}</dd></div>
              <div class="total"><dt>Efectivo esperado</dt><dd>{{ money(s.expectedClosingCash) }}</dd></div>
            </dl>
          </section>

          <!-- ===== Arqueo ===== -->
          <section class="caja-card">
            <h2>Arqueo de efectivo</h2>
            <p class="caja-hint">Cuenta el dinero que hay en la caja y anota cuántos billetes y monedas tienes de cada uno.</p>

            <app-cashier-cash-counter [(counts)]="counts"></app-cashier-cash-counter>
          </section>

          <!-- ===== Resultado ===== -->
          <section class="caja-card">
            <h2>Resultado del arqueo</h2>

            <div class="caja-diff" [ngClass]="state()">
              <div class="caja-diff-row"><span>Esperado</span><span>{{ money(s.expectedClosingCash) }}</span></div>
              <div class="caja-diff-row"><span>Contado</span><span>{{ money(counted()) }}</span></div>
              <div class="caja-diff-result">
                @switch (state()) {
                  @case ('balanced') { <strong>Caja cuadrada</strong> }
                  @case ('surplus') { <strong>Sobrante</strong><span>{{ money(difference()) }}</span> }
                  @case ('shortage') { <strong>Faltante</strong><span>{{ money(-difference()) }}</span> }
                }
              </div>
            </div>

            <label class="caja-label" for="caja-close-notes">
              Observaciones {{ needsNote() ? '(obligatorias: hay diferencia)' : '(opcional)' }}
            </label>
            <textarea id="caja-close-notes" rows="2" [ngModel]="notes()" (ngModelChange)="notes.set($event)"
              placeholder="Ej: faltaron $1.000 por vuelto mal dado"></textarea>

            @if (error()) {
              <div class="caja-alert danger" role="alert"><lucide-angular [img]="AlertIcon" size="16"></lucide-angular><span>{{ error() }}</span></div>
            }

            <button type="button" class="caja-btn primary xl" (click)="confirming.set(true)" [disabled]="!canClose() || busy()">
              <lucide-angular [img]="LockIcon" size="18"></lucide-angular> Cerrar caja
            </button>
          </section>
        </div>
      </div>

      @if (confirming()) {
        <div class="caja-overlay" (click)="confirming.set(false)">
          <div class="caja-modal" role="alertdialog" aria-modal="true" (click)="$event.stopPropagation()">
            <header class="caja-modal-head">
              <div><strong class="caja-modal-title">¿Cerrar la caja?</strong>
                <span class="caja-modal-kicker">Una vez cerrada no se pueden registrar más ventas en este turno.</span></div>
            </header>
            <div class="caja-modal-body">
              <div class="caja-diff" [ngClass]="state()">
                <div class="caja-diff-row"><span>Esperado</span><span>{{ money(s.expectedClosingCash) }}</span></div>
                <div class="caja-diff-row"><span>Contado</span><span>{{ money(counted()) }}</span></div>
                <div class="caja-diff-result">
                  @switch (state()) {
                    @case ('balanced') { <strong>Caja cuadrada</strong> }
                    @case ('surplus') { <strong>Sobrante</strong><span>{{ money(difference()) }}</span> }
                    @case ('shortage') { <strong>Faltante</strong><span>{{ money(-difference()) }}</span> }
                  }
                </div>
              </div>
            </div>
            <footer class="caja-modal-foot">
              <button type="button" class="caja-btn" (click)="confirming.set(false)" [disabled]="busy()">Revisar</button>
              <button type="button" class="caja-btn primary lg" (click)="close()" [disabled]="busy()">
                {{ busy() ? 'Cerrando…' : 'Sí, cerrar caja' }}
              </button>
            </footer>
          </div>
        </div>
      }
    }
  `,
})
export class CashierClosingComponent implements OnInit {
  protected readonly store = inject(CashierStore);

  readonly BackIcon = ArrowLeft;
  readonly PrintIcon = Printer;
  readonly LockIcon = LockKeyhole;
  readonly AlertIcon = TriangleAlert;
  readonly money = clp;

  /** Volver a la venta sin cerrar */
  readonly back = output<void>();
  /** La caja quedó cerrada */
  readonly closed = output<void>();

  readonly counts = signal<Record<number, number>>({});
  readonly notes = signal('');
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly counted = computed(() => countTotal(this.counts()));
  readonly difference = computed(() => this.counted() - Number(this.store.session()?.expectedClosingCash ?? 0));
  readonly state = computed<'balanced' | 'surplus' | 'shortage'>(() => {
    const diff = this.difference();
    return Math.abs(diff) < 1 ? 'balanced' : diff > 0 ? 'surplus' : 'shortage';
  });
  readonly needsNote = computed(() => this.state() !== 'balanced');
  readonly canClose = computed(() => !this.needsNote() || this.notes().trim().length > 0);

  readonly deposits = computed(() => (this.store.session()?.cashDeposits || []).reduce((sum, m) => sum + Number(m.amount), 0));
  readonly withdrawals = computed(() => (this.store.session()?.cashWithdrawals || []).reduce((sum, m) => sum + Number(m.amount), 0));

  ngOnInit(): void {
    // Los totales del turno se leen al día antes de cuadrar
    this.store.refresh().subscribe({ error: () => undefined });
  }

  print(): void {
    const session = this.store.session();
    if (!session) return;
    printHtml(
      buildSessionReportHtml(session, this.store.companyName(), {
        counted: this.counted(),
        difference: this.difference(),
        countDetail: describeCount(this.counts()),
        closed: false,
      }),
      `Arqueo ${session.sessionNumber}`
    );
  }

  close(): void {
    if (this.busy()) return;
    const detail = describeCount(this.counts());
    const notes = [this.notes().trim(), detail ? `Conteo: ${detail}` : ''].filter(Boolean).join(' · ');

    this.busy.set(true);
    this.error.set(null);
    this.store.closeRegister(this.counted(), notes).subscribe({
      next: () => {
        this.busy.set(false);
        this.confirming.set(false);
        this.closed.emit();
      },
      error: err => {
        this.busy.set(false);
        this.confirming.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo cerrar la caja'));
      },
    });
  }
}
