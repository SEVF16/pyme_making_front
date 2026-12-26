import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule, Calculator, LockOpen, TriangleAlert } from 'lucide-angular';
import { CashierStore, TERMINALS } from './cashier.store';
import { CashierCashCounterComponent } from './cashier-cash-counter.component';
import { clp, countTotal, describeCount } from './cashier.util';
import { apiErrorMessage } from '../../shared/utils/http-error.util';

/** Pantalla de apertura de caja: elegir la caja y declarar el efectivo con que se parte el turno */
@Component({
  selector: 'app-cashier-open',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, CashierCashCounterComponent],
  template: `
    <div class="caja-center">
      <section class="caja-card caja-open" [class.counting]="counting()">
        <header class="caja-card-head">
          <span class="caja-badge-icon"><lucide-angular [img]="OpenIcon" size="22"></lucide-angular></span>
          <div>
            <h1>Abrir caja</h1>
            <p>Hola {{ store.cashierName() }}. Elige tu caja y cuenta el efectivo con que partes.</p>
          </div>
        </header>

        <div class="caja-open-body">
        <div class="caja-open-form">
        <div class="caja-field">
          <span class="caja-label">Caja</span>
          <div class="caja-choices">
            @for (t of terminals; track t.id) {
              <button
                type="button"
                class="caja-choice"
                [class.active]="store.terminal().id === t.id"
                [disabled]="takenBy(t.id) !== null"
                (click)="store.selectTerminal(t)">
                <strong>{{ t.name }}</strong>
                @if (takenBy(t.id); as who) {
                  <small>En uso · {{ who }}</small>
                } @else {
                  <small>Disponible</small>
                }
              </button>
            }
          </div>
        </div>

        <div class="caja-field">
          <span class="caja-label">Efectivo inicial en caja</span>
          <div class="caja-money-input">
            <span>$</span>
            <input
              type="number" min="0" inputmode="numeric" placeholder="0"
              [ngModel]="openingCash()"
              (ngModelChange)="openingCash.set($event === null || $event === '' ? null : +$event)"
              [disabled]="counting()" />
          </div>
          <button type="button" class="caja-link" (click)="toggleCounting()">
            <lucide-angular [img]="CountIcon" size="14"></lucide-angular>
            {{ counting() ? 'Ingresar un monto directo' : 'Contar billetes y monedas' }}
          </button>
        </div>

        <div class="caja-field">
          <label class="caja-label" for="caja-open-notes">Notas del turno (opcional)</label>
          <textarea id="caja-open-notes" rows="2" [(ngModel)]="notes" placeholder="Ej: turno mañana"></textarea>
        </div>

        @if (error()) {
          <div class="caja-alert danger" role="alert">
            <lucide-angular [img]="AlertIcon" size="16"></lucide-angular>
            <span>{{ error() }}</span>
          </div>
        }

        <button type="button" class="caja-btn primary lg" (click)="open()" [disabled]="busy() || !canOpen()">
          {{ busy() ? 'Abriendo…' : 'Abrir caja con ' + money(amount()) }}
        </button>
        </div>

        @if (counting()) {
          <div class="caja-open-count">
            <span class="caja-label">Conteo de billetes y monedas</span>
            <app-cashier-cash-counter [(counts)]="counts"></app-cashier-cash-counter>
          </div>
        }
        </div>
      </section>
    </div>
  `,
})
export class CashierOpenComponent implements OnInit {
  protected readonly store = inject(CashierStore);

  readonly OpenIcon = LockOpen;
  readonly CountIcon = Calculator;
  readonly AlertIcon = TriangleAlert;
  readonly terminals = TERMINALS;
  readonly money = clp;

  readonly openingCash = signal<number | null>(null);
  readonly counting = signal(false);
  readonly counts = signal<Record<number, number>>({});
  notes = '';

  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  /** Monto con que se abre: el contado si se está contando, o el escrito */
  readonly amount = computed(() => (this.counting() ? countTotal(this.counts()) : this.openingCash() ?? 0));
  readonly canOpen = computed(() => this.amount() >= 0 && !this.takenBy(this.store.terminal().id));

  ngOnInit(): void {
    // La caja recordada puede estar en uso: se propone la primera que esté libre
    if (this.takenBy(this.store.terminal().id)) {
      const free = this.terminals.find(t => !this.takenBy(t.id));
      if (free) this.store.selectTerminal(free);
    }
  }

  /** Nombre de quien tiene abierta esa caja, si está en uso */
  takenBy(terminalId: string): string | null {
    return this.store.otherSessions().find(s => s.posTerminalId === terminalId)?.openedByName ?? null;
  }

  toggleCounting(): void {
    this.counting.update(v => !v);
  }

  open(): void {
    if (this.busy() || !this.canOpen()) return;

    const detail = this.counting() ? describeCount(this.counts()) : '';
    const notes = [this.notes.trim(), detail ? `Conteo inicial: ${detail}` : ''].filter(Boolean).join(' · ');

    this.busy.set(true);
    this.error.set(null);
    this.store.openRegister(this.amount(), notes).subscribe({
      next: () => this.busy.set(false),
      error: err => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo abrir la caja'));
      },
    });
  }
}
