import { CommonModule } from '@angular/common';
import { Component, HostListener, NgZone, OnDestroy, OnInit, ViewEncapsulation, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  Banknote, Calculator, LayoutDashboard, LogOut, LucideAngularModule, Maximize2, Minimize2, Printer, Receipt, Store,
  TriangleAlert,
} from 'lucide-angular';
import { AuthService } from '../../services/auth.service';
import { USER_ROLE_LABELS, UserRole } from '../../interfaces/users/users.interfaces';
import { printHtml } from '../../shared/utils/print.util';
import { CashierStore } from './cashier.store';
import { CashierOpenComponent } from './cashier-open.component';
import { CashierSaleComponent } from './cashier-sale.component';
import { CashierMovementComponent } from './cashier-movement.component';
import { CashierHistoryComponent } from './cashier-history.component';
import { CashierClosingComponent } from './cashier-closing.component';
import { buildSessionReportHtml, cartStorageKey, clp } from './cashier.util';

/**
 * Caja del cajero (/caja): una pantalla completa e independiente del menú del sistema para
 * vender y cuadrar la caja. Solo la usan los roles que venden (ver cashier.guard).
 */
@Component({
  selector: 'app-cashier',
  standalone: true,
  imports: [
    CommonModule, LucideAngularModule, CashierOpenComponent, CashierSaleComponent,
    CashierMovementComponent, CashierHistoryComponent, CashierClosingComponent,
  ],
  providers: [CashierStore],
  templateUrl: './cashier.component.html',
  styleUrl: './cashier.component.scss',
  // Los estilos `.caja-*` los comparten todos los componentes de la caja
  encapsulation: ViewEncapsulation.None,
})
export class CashierComponent implements OnInit, OnDestroy {
  protected readonly store = inject(CashierStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);

  readonly StoreIcon = Store;
  readonly HistoryIcon = Receipt;
  readonly CashIcon = Banknote;
  readonly ClosingIcon = Calculator;
  readonly DashboardIcon = LayoutDashboard;
  readonly LogoutIcon = LogOut;
  readonly FullscreenIcon = Maximize2;
  readonly ExitFullscreenIcon = Minimize2;
  readonly PrintIcon = Printer;
  readonly AlertIcon = TriangleAlert;
  readonly money = clp;

  /** Qué se ve en el área principal cuando la caja está abierta */
  readonly view = signal<'sale' | 'closing'>('sale');
  /** Diálogo abierto encima de la venta */
  readonly panel = signal<'history' | 'movement' | null>(null);
  readonly menuOpen = signal(false);
  readonly isFullscreen = signal(false);
  readonly clock = signal(this.formatClock());

  private timer?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    this.store.load();
    // El reloj corre fuera de la zona de Angular: un temporizador periódico dentro de ella impide que
    // la app se considere estable y Angular no limpia el HTML que entregó el servidor (queda el login detrás).
    this.zone.runOutsideAngular(() => {
      this.timer = setInterval(() => this.zone.run(() => this.clock.set(this.formatClock())), 20000);
    });
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  get roleLabel(): string {
    return USER_ROLE_LABELS[(this.auth.currentUser?.role || '') as UserRole] || '';
  }

  get initials(): string {
    return this.auth.getUserInitials?.() || this.store.cashierName().slice(0, 2).toUpperCase();
  }

  private formatClock(): string {
    return new Date().toLocaleString('es-CL', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  // ==================== ACCIONES ====================

  /** Una venta cobrada cambia los totales de la caja: se vuelven a leer */
  onSaleCompleted(): void {
    this.store.refresh().subscribe({ error: () => undefined });
  }

  onRegisterClosed(): void {
    const closed = this.store.closedSession();
    if (closed) {
      try {
        localStorage.removeItem(cartStorageKey(closed.id));
      } catch {
        // sin almacenamiento: nada que limpiar
      }
    }
    this.view.set('sale');
    this.panel.set(null);
  }

  printClosedReport(): void {
    const closed = this.store.closedSession();
    if (closed) printHtml(buildSessionReportHtml(closed, this.store.companyName()), `Cierre ${closed.sessionNumber}`);
  }

  openAnotherRegister(): void {
    this.store.closedSession.set(null);
    this.store.load();
  }

  goToSystem(): void {
    this.menuOpen.set(false);
    this.router.navigate(['/dashboard']);
  }

  logout(): void {
    this.menuOpen.set(false);
    this.auth.logout().subscribe(() => this.router.navigate(['/login']));
  }

  toggleFullscreen(): void {
    const doc = document;
    if (!doc.fullscreenElement) {
      doc.documentElement.requestFullscreen?.().catch(() => undefined);
    } else {
      doc.exitFullscreen?.().catch(() => undefined);
    }
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.isFullscreen.set(!!document.fullscreenElement);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.menuOpen() && !(event.target as HTMLElement).closest('.caja-user')) this.menuOpen.set(false);
  }
}
