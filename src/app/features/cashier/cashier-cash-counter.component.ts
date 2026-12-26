import { CommonModule } from '@angular/common';
import { Component, computed, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule, Minus, Plus } from 'lucide-angular';
import { DENOMINATIONS, clp, countTotal } from './cashier.util';

/**
 * Contador de billetes y monedas: el cajero anota cuántos tiene de cada denominación y el
 * total se calcula solo. Se usa al abrir la caja (efectivo inicial) y al cuadrarla (arqueo).
 *
 * Uso: <app-cashier-cash-counter [(counts)]="counts" />
 */
@Component({
  selector: 'app-cashier-cash-counter',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="caja-counter">
      @for (d of denominations; track d.value) {
        <div class="caja-counter-row">
          <span class="caja-denom" [class.coin]="d.kind === 'coin'">{{ money(d.value) }}</span>
          <div class="caja-stepper">
            <button type="button" (click)="step(d.value, -1)" [disabled]="!(counts()[d.value] > 0)" [attr.aria-label]="'Quitar ' + money(d.value)">
              <lucide-angular [img]="MinusIcon" size="14"></lucide-angular>
            </button>
            <input
              type="number" min="0" inputmode="numeric"
              [ngModel]="counts()[d.value] || 0"
              (ngModelChange)="set(d.value, $event)"
              (focus)="$any($event.target).select()"
              [attr.aria-label]="'Cantidad de ' + money(d.value)" />
            <button type="button" (click)="step(d.value, 1)" [attr.aria-label]="'Agregar ' + money(d.value)">
              <lucide-angular [img]="PlusIcon" size="14"></lucide-angular>
            </button>
          </div>
          <span class="caja-counter-sub" [class.muted]="!counts()[d.value]">{{ money((counts()[d.value] || 0) * d.value) }}</span>
        </div>
      }
      <div class="caja-counter-total">
        <span>Total contado</span>
        <strong>{{ money(total()) }}</strong>
      </div>
    </div>
  `,
})
export class CashierCashCounterComponent {
  readonly PlusIcon = Plus;
  readonly MinusIcon = Minus;
  readonly denominations = DENOMINATIONS;
  readonly money = clp;

  /** { valor: cantidad }, enlazable con [(counts)] */
  readonly counts = model<Record<number, number>>({});
  readonly total = computed(() => countTotal(this.counts()));

  step(value: number, delta: number): void {
    this.set(value, (this.counts()[value] || 0) + delta);
  }

  set(value: number, raw: number | string | null): void {
    const quantity = Math.max(0, Math.trunc(Number(raw) || 0));
    this.counts.update(current => ({ ...current, [value]: quantity }));
  }
}
