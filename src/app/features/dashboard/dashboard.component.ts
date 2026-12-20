import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Boxes, CreditCard, FileText, LucideAngularModule, Minus,
  Package, PackageX, Receipt, RefreshCw, ShoppingCart, Store, Table2, TriangleAlert, Truck, Users, Wallet
} from 'lucide-angular';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';

import { ReportingService } from '../../services/reporting/reporting.service';
import { InventoryService } from '../../services/inventory/inventory.service';
import { AuthService } from '../../services/auth.service';
import { ChartBar, axisLabelStep, buildBars, buildTicks, maxBarIndex } from '../../shared/utils/chart.utils';
import {
  ExecutiveDashboardDto, ReportPeriod, SalesByPeriodDto, TopProductsDto
} from '../../interfaces/reporting.interfaces';

const PERIODS: { value: ReportPeriod; label: string; compare: string }[] = [
  { value: ReportPeriod.TODAY, label: 'Hoy', compare: 'vs. ayer' },
  { value: ReportPeriod.THIS_WEEK, label: 'Semana', compare: 'vs. semana anterior' },
  { value: ReportPeriod.THIS_MONTH, label: 'Mes', compare: 'vs. mes anterior' },
  { value: ReportPeriod.THIS_QUARTER, label: 'Trimestre', compare: 'vs. trimestre anterior' },
  { value: ReportPeriod.THIS_YEAR, label: 'Año', compare: 'vs. año anterior' },
];

const clp = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
const clpCompact = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', notation: 'compact', maximumFractionDigits: 1 });

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule, LucideAngularModule],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit {
  readonly SalesIcon = Receipt;
  readonly PurchasesIcon = ShoppingCart;
  readonly ReceivableIcon = Wallet;
  readonly TicketIcon = CreditCard;
  readonly ChartIcon = BarChart3;
  readonly TableIcon = Table2;
  readonly RefreshIcon = RefreshCw;
  readonly UpIcon = ArrowUpRight;
  readonly DownIcon = ArrowDownRight;
  readonly FlatIcon = Minus;
  readonly ArrowIcon = ArrowRight;
  readonly AlertIcon = TriangleAlert;
  readonly OutIcon = PackageX;
  readonly BoxesIcon = Boxes;
  readonly PackageIcon = Package;

  readonly periods = PERIODS;
  readonly shortcuts = [
    { label: 'Nueva factura', text: 'Emite un documento de venta', icon: FileText, link: '/invoices', query: { new: '1' } },
    { label: 'Venta POS', text: 'Registra una venta en caja', icon: Store, link: '/pos/sales/new' },
    { label: 'Inventario', text: 'Ingresos, salidas y transferencias', icon: Boxes, link: '/inventory' },
    { label: 'Orden de compra', text: 'Abastece tus bodegas', icon: Truck, link: '/purchase-orders', query: { new: '1' } },
    { label: 'Clientes', text: 'Gestiona tu cartera', icon: Users, link: '/customers' },
    { label: 'Reportes', text: 'Analiza el desempeño', icon: BarChart3, link: '/reporting' },
  ];

  readonly period = signal<ReportPeriod>(ReportPeriod.THIS_MONTH);
  readonly dashboard = signal<ExecutiveDashboardDto | null>(null);
  readonly sales = signal<SalesByPeriodDto | null>(null);
  readonly topProducts = signal<TopProductsDto | null>(null);
  readonly lowStockCount = signal(0);
  readonly outOfStockCount = signal(0);

  readonly firstLoad = signal(true);
  readonly refreshing = signal(false);
  readonly reportsError = signal(false);
  readonly showTable = signal(false);
  readonly hovered = signal<number | null>(null);

  readonly greeting: string;
  readonly today = new Date();

  readonly compareLabel = computed(() => PERIODS.find(p => p.value === this.period())?.compare ?? '');

  /** Barras del gráfico (diarias; mensuales si el período supera ~6 semanas) */
  readonly bars = computed<ChartBar[]>(() =>
    buildBars((this.sales()?.data ?? []).map(r => ({
      date: r.date,
      value: Number(r.totalSales) || 0,
      count: Number(r.invoiceCount) || 0,
    })))
  );

  readonly maxIndex = computed(() => maxBarIndex(this.bars()));

  /** Ticks del eje Y (0, 1/2, máximo redondeado) */
  readonly ticks = computed(() => buildTicks(this.bars()));

  /** Muestra solo algunas etiquetas del eje X cuando hay muchas barras */
  readonly labelStep = computed(() => axisLabelStep(this.bars().length));

  readonly topMax = computed(() => Math.max(...(this.topProducts()?.products ?? []).map(p => p.totalRevenue), 0));

  readonly overdueSeverity = computed(() => {
    const pct = this.dashboard()?.accountsReceivable.overduePercentage ?? 0;
    return pct >= 30 ? 'danger' : pct >= 10 ? 'warning' : 'success';
  });

  constructor(
    private reporting: ReportingService,
    private inventory: InventoryService,
    private authService: AuthService,
    readonly router: Router,
  ) {
    const hour = new Date().getHours();
    const name = (this.authService.getUserDisplayName() || '').split(/[\s@]/)[0];
    const salute = hour < 12 ? 'Buenos días' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';
    this.greeting = name ? `${salute}, ${name}` : salute;
  }

  ngOnInit(): void {
    this.load();
    this.loadInventoryAlerts();
  }

  setPeriod(period: ReportPeriod): void {
    if (period === this.period()) return;
    this.period.set(period);
    this.load();
  }

  load(): void {
    const request = { period: this.period() };
    this.refreshing.set(true);
    this.reportsError.set(false);
    this.hovered.set(null);

    let failures = 0;
    const safe = <T>(source: Observable<T>): Observable<T | null> =>
      source.pipe(catchError(() => { failures++; return of(null); }));

    forkJoin({
      dashboard: safe(this.reporting.getExecutiveDashboard(request)),
      sales: safe(this.reporting.getSalesByPeriod(request)),
      top: safe(this.reporting.getTopSellingProducts({ ...request, limit: 5 })),
    })
      .pipe(finalize(() => {
        this.refreshing.set(false);
        this.firstLoad.set(false);
      }))
      .subscribe(({ dashboard, sales, top }) => {
        this.dashboard.set(dashboard);
        this.sales.set(sales);
        this.topProducts.set(top);
        this.reportsError.set(failures === 3);
      });
  }

  private loadInventoryAlerts(): void {
    forkJoin({
      low: this.inventory.getLowStock(10).pipe(catchError(() => of([]))),
      out: this.inventory.getOutOfStock().pipe(catchError(() => of([]))),
    }).subscribe(({ low, out }) => {
      this.lowStockCount.set(low.filter(s => (s.quantity || 0) > 0).length);
      this.outOfStockCount.set(out.length);
    });
  }

  // ==================== FORMATO ====================

  money(value: number | null | undefined): string {
    return clp.format(Number(value) || 0);
  }

  moneyCompact(value: number | null | undefined): string {
    const n = Number(value) || 0;
    return Math.abs(n) < 1_000_000 ? clp.format(n) : clpCompact.format(n);
  }

  trendDirection(trend: number | null | undefined): 'up' | 'down' | 'flat' {
    const t = Number(trend) || 0;
    return t > 0.05 ? 'up' : t < -0.05 ? 'down' : 'flat';
  }

  trendText(trend: number | null | undefined): string {
    const t = Number(trend) || 0;
    return `${t > 0 ? '+' : ''}${t.toLocaleString('es-CL', { maximumFractionDigits: 1 })}%`;
  }

  topShare(revenue: number): number {
    const max = this.topMax();
    return max > 0 ? Math.max(2, (revenue / max) * 100) : 0;
  }

}
