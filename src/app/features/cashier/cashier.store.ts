import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AuthService } from '../../services/auth.service';
import { POSSessionsService } from '../../services/pos/pos-sessions.service';
import { POSSessionResponseDto } from '../../interfaces/pos.interfaces';
import { apiErrorMessage } from '../../shared/utils/http-error.util';

export interface CashierTerminal {
  id: string;
  name: string;
}

/** Cajas que se pueden abrir desde esta pantalla */
export const TERMINALS: CashierTerminal[] = [1, 2, 3, 4].map(n => ({ id: `CAJA-0${n}`, name: `Caja ${n}` }));

const TERMINAL_KEY = 'caja.terminal';

/**
 * Estado de la caja del cajero: sesión abierta, terminal y operaciones sobre la sesión
 * (abrir, cerrar, retiros e ingresos de efectivo).
 *
 * Se provee a nivel del componente de la caja: cada vez que se entra a /caja empieza limpio.
 */
@Injectable()
export class CashierStore {
  private readonly sessionsApi = inject(POSSessionsService);
  private readonly auth = inject(AuthService);

  readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  readonly error = signal<string | null>(null);

  /** Sesión de caja abierta por este cajero */
  readonly session = signal<POSSessionResponseDto | null>(null);
  /** Sesión que el cajero acaba de cerrar (para mostrar el resumen final) */
  readonly closedSession = signal<POSSessionResponseDto | null>(null);
  /** Cajas abiertas por otras personas */
  readonly otherSessions = signal<POSSessionResponseDto[]>([]);
  readonly terminal = signal<CashierTerminal>(this.readTerminal());

  readonly cashierId = computed(() => this.auth.currentUser?.id ?? '');
  readonly cashierName = computed(() => this.auth.getUserDisplayName(this.auth.currentUser) || 'Cajero');
  readonly companyName = computed(() => this.auth.currentUser?.company?.name || '');
  /** Admin y gerente pueden devolver ventas y ver todo el turno */
  readonly isSupervisor = computed(() => ['admin', 'manager'].includes(this.auth.currentUser?.role || ''));

  /** Busca la caja abierta de este cajero (si cerró la pestaña, la retoma) */
  load(): void {
    this.status.set('loading');
    this.error.set(null);

    this.sessionsApi.getOpenSessions().subscribe({
      next: sessions => {
        const mine = sessions.find(s => s.openedBy === this.cashierId()) ?? null;
        this.session.set(mine);
        this.otherSessions.set(sessions.filter(s => s !== mine));
        if (mine) this.terminal.set({ id: mine.posTerminalId, name: mine.posTerminalName });
        this.status.set('ready');
      },
      error: err => {
        this.error.set(apiErrorMessage(err, 'No se pudo consultar el estado de la caja'));
        this.status.set('error');
      },
    });
  }

  selectTerminal(terminal: CashierTerminal): void {
    this.terminal.set(terminal);
    try {
      localStorage.setItem(TERMINAL_KEY, JSON.stringify(terminal));
    } catch {
      // sin almacenamiento: se usa solo en esta sesión del navegador
    }
  }

  openRegister(openingCash: number, notes?: string): Observable<POSSessionResponseDto> {
    const companyId = this.auth.tenantId;
    const terminal = this.terminal();
    return this.sessionsApi
      .openSession({
        companyId: companyId || '',
        posTerminalId: terminal.id,
        posTerminalName: terminal.name,
        openedBy: this.cashierId(),
        openedByName: this.cashierName(),
        openingCash,
        openingNotes: notes?.trim() || undefined,
      })
      .pipe(tap(session => {
        this.closedSession.set(null);
        this.session.set(session);
      }));
  }

  /** Vuelve a pedir la sesión para tener los totales al día (después de cada venta o movimiento) */
  refresh(): Observable<POSSessionResponseDto> {
    const id = this.session()?.id;
    return this.sessionsApi.getById(id as string).pipe(tap(session => this.session.set(session)));
  }

  withdraw(amount: number, reason: string): Observable<POSSessionResponseDto> {
    return this.sessionsApi
      .withdrawCash(this.session()!.id, { amount, reason, authorizedBy: this.cashierName() })
      .pipe(tap(session => this.session.set(session)));
  }

  deposit(amount: number, reason: string): Observable<POSSessionResponseDto> {
    return this.sessionsApi
      .depositCash(this.session()!.id, { amount, reason, authorizedBy: this.cashierName() })
      .pipe(tap(session => this.session.set(session)));
  }

  closeRegister(actualClosingCash: number, notes?: string): Observable<POSSessionResponseDto> {
    return this.sessionsApi
      .closeSession(this.session()!.id, {
        actualClosingCash,
        closedBy: this.cashierId(),
        closedByName: this.cashierName(),
        closingNotes: notes?.trim() || undefined,
      })
      .pipe(tap(closed => {
        this.closedSession.set(closed);
        this.session.set(null);
      }));
  }

  /** Terminal con el que se abrió la última vez en este navegador */
  private readTerminal(): CashierTerminal {
    try {
      const stored = JSON.parse(localStorage.getItem(TERMINAL_KEY) || 'null');
      const known = TERMINALS.find(t => t.id === stored?.id);
      if (known) return known;
    } catch {
      // se ignora: se usa la caja 1
    }
    return TERMINALS[0];
  }
}
