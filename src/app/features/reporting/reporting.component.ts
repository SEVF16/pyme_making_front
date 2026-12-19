// reporting.component.ts
import { Component, Inject, OnInit, PLATFORM_ID, computed, signal } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { DropdownModule } from 'primeng/dropdown';
import { TooltipModule } from 'primeng/tooltip';
import {
  ArrowDownRight, ArrowUpRight, BarChart3, Boxes, CircleAlert, Download, History, LayoutDashboard,
  LucideAngularModule, Minus, Package, Receipt, RefreshCw, Search, ShoppingCart, Table2, TriangleAlert, Wallet
} from 'lucide-angular';

import { ReportingService } from '../../services/reporting/reporting.service';
import {
  ExecutiveDashboardDto,
  SalesByPeriodDto,
  TopProductsDto,
  OverdueReceivablesDto,
  ValuedInventoryDto,
  PosCashSummaryDto,
  ReportPeriod,
  REPORT_PERIOD_LABELS,
  AGING_CATEGORY_LABELS,
  AgingCategory,
} from '../../interfaces/reporting.interfaces';
import {
  ChartBar, axisLabelStep, buildBars, buildTicks, downloadCsv, maxBarIndex, parseLocalDate
} from '../../shared/utils/chart.utils';

type ReportView = 'dashboard' | 'sales' | 'products' | 'receivables' | 'inventory' | 'pos-cash';

interface Segment {
  key: string;
  label: string;
  amount: number;
  count?: number;
  share: number;
  color: string;
}

const clp = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
const clpCompact = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', notation: 'compact', maximumFractionDigits: 1 });
const num = new Intl.NumberFormat('es-CL');

/** Severidad de la antigüedad (paleta de estado: bien → crítico) */
const AGING_COLORS: Record<AgingCategory, string> = {
  CURRENT: '#0aac23',
  '1-30': '#fbb315',
  '31-60': '#f18a59',
  '61-90': '#dc3c3d',
  '90+': '#991b1b',
};

/** Métodos de pago: paleta categórica validada (índigo de marca, naranjo, aqua) */
const PAYMENT_COLORS = { cash: '#6366f1', card: '#f47230', other: '#00b894' };

@Component({
  selector: 'app-reporting',
  standalone: true,
  imports: [CommonModule, FormsModule, DropdownModule, TooltipModule, LucideAngularModule],
  templateUrl: './reporting.component.html',
  styleUrl: './reporting.component.scss'
})
export class ReportingComponent implements OnInit {
  readonly ReportIcon = BarChart3;
  readonly RefreshIcon = RefreshCw;
  readonly DownloadIcon = Download;
  readonly UpIcon = ArrowUpRight;
  readonly DownIcon = ArrowDownRight;
  readonly FlatIcon = Minus;
  readonly AlertIcon = TriangleAlert;
  readonly ErrorIcon = CircleAlert;
  readonly ChartIcon = BarChart3;
  readonly TableIcon = Table2;
  readonly SearchIcon = Search;
  readonly HistoryIcon = History;
  readonly SalesIcon = Receipt;
  readonly PurchasesIcon = ShoppingCart;
  readonly WalletIcon = Wallet;
  readonly BoxesIcon = Boxes;
  readonly PackageIcon = Package;

  readonly views: { id: ReportView; label: string; icon: any; hint: string }[] = [
    { id: 'dashboard', label: 'Resumen', icon: LayoutDashboard, hint: 'Indicadores clave del período' },
    { id: 'sales', label: 'Ventas', icon: Receipt, hint: 'Ventas diarias, IVA y neto' },
    { id: 'products', label: 'Productos', icon: Package, hint: 'Productos más vendidos' },
    { id: 'receivables', label: 'Cuentas por cobrar', icon: Wallet, hint: 'Facturas vencidas y antigüedad' },
    { id: 'inventory', label: 'Inventario', icon: Boxes, hint: 'Valorización del stock actual' },
    { id: 'pos-cash', label: 'Caja POS', icon: ShoppingCart, hint: 'Cuadratura de caja y medios de pago' },
  ];

  readonly periodOptions = (Object.keys(REPORT_PERIOD_LABELS) as ReportPeriod[])
    .filter(p => p !== ReportPeriod.CUSTOM)
    .map(value => ({ value, label: REPORT_PERIOD_LABELS[value] }));

  readonly limitOptions = [5, 10, 20, 50].map(value => ({ value, label: `Top ${value}` }));

  readonly paymentColors = PAYMENT_COLORS;

  // Estado
  readonly activeView = signal<ReportView>('dashboard');
  selectedPeriod: ReportPeriod = ReportPeriod.THIS_MONTH;
  topProductsLimit = 10;

  readonly dashboard = signal<ExecutiveDashboardDto | null>(null);
  readonly salesReport = signal<SalesByPeriodDto | null>(null);
  readonly topProducts = signal<TopProductsDto | null>(null);
  readonly overdueReceivables = signal<OverdueReceivablesDto | null>(null);
  readonly inventory = signal<ValuedInventoryDto | null>(null);
  readonly posCashSummary = signal<PosCashSummaryDto | null>(null);

  /** Peticiones en curso por clave */
  readonly loading = signal<Record<string, boolean>>({});
  readonly errors = signal<Record<string, string | null>>({});

  // Interacción
  readonly showSalesTable = signal(false);
  readonly hoveredBar = signal<number | null>(null);
  readonly inventorySearch = signal('');
  readonly onlyRestock = signal(false);

  private readonly isBrowser: boolean;

  // ==================== DERIVADOS ====================

  readonly activeMeta = computed(() => this.views.find(v => v.id === this.activeView())!);

  readonly salesBars = computed<ChartBar[]>(() =>
    buildBars((this.salesReport()?.data ?? []).map(d => ({
      date: d.date,
      value: Number(d.totalSales) || 0,
      count: Number(d.invoiceCount) || 0,
    })))
  );
  readonly salesTicks = computed(() => buildTicks(this.salesBars()));
  readonly salesMaxIndex = computed(() => maxBarIndex(this.salesBars()));
  readonly salesLabelStep = computed(() => axisLabelStep(this.salesBars().length));

  readonly receivableSegments = computed<Segment[]>(() => {
    const d = this.dashboard();
    if (!d) return [];
    const total = d.accountsReceivable.total || 0;
    const items = [
      { key: 'current', label: 'Al día', amount: d.accountsReceivable.current, color: AGING_COLORS.CURRENT },
      { key: 'overdue', label: 'Vencido', amount: d.accountsReceivable.overdue, color: AGING_COLORS['61-90'] },
    ];
    return items.map(i => ({ ...i, share: total > 0 ? (i.amount / total) * 100 : 0 }));
  });

  readonly agingSegments = computed<Segment[]>(() => {
    const r = this.overdueReceivables();
    if (!r) return [];
    const buckets: { key: AgingCategory; data: { amount: number; count: number } }[] = [
      { key: 'CURRENT', data: r.aging.current },
      { key: '1-30', data: r.aging.days1to30 },
      { key: '31-60', data: r.aging.days31to60 },
      { key: '61-90', data: r.aging.days61to90 },
      { key: '90+', data: r.aging.days90plus },
    ];
    const total = buckets.reduce((s, b) => s + (b.data?.amount || 0), 0);
    return buckets.map(b => ({
      key: b.key,
      label: AGING_CATEGORY_LABELS[b.key],
      amount: b.data?.amount || 0,
      count: b.data?.count || 0,
      share: total > 0 ? ((b.data?.amount || 0) / total) * 100 : 0,
      color: AGING_COLORS[b.key],
    }));
  });

  readonly paymentSegments = computed<Segment[]>(() => {
    const p = this.posCashSummary();
    if (!p) return [];
    const total = p.sales.total || 0;
    return [
      { key: 'cash', label: 'Efectivo', amount: p.sales.cash, color: PAYMENT_COLORS.cash },
      { key: 'card', label: 'Tarjeta', amount: p.sales.card, color: PAYMENT_COLORS.card },
      { key: 'other', label: 'Otros', amount: p.sales.other, color: PAYMENT_COLORS.other },
    ].map(s => ({ ...s, share: total > 0 ? (s.amount / total) * 100 : 0 }));
  });

  readonly topRevenueMax = computed(() =>
    Math.max(...(this.topProducts()?.products ?? []).map(p => p.totalRevenue), 0)
  );

  readonly categoryMax = computed(() =>
    Math.max(...(this.inventory()?.byCategory ?? []).map(c => c.totalValue), 0)
  );

  readonly filteredInventory = computed(() => {
    const items = this.inventory()?.items ?? [];
    const term = this.inventorySearch().trim().toLowerCase();
    return items.filter(i => {
      if (this.onlyRestock() && !i.needsRestock) return false;
      if (!term) return true;
      return [i.productName, i.productCode, i.category].some(v => (v || '').toLowerCase().includes(term));
    });
  });

  readonly periodRange = computed(() => {
    const view = this.activeView();
    const source =
      view === 'dashboard' ? this.dashboard()?.period :
      view === 'sales' ? this.salesReport()?.period :
      view === 'products' ? this.topProducts()?.period :
      view === 'pos-cash' ? this.posCashSummary()?.period : null;
    if (!source) return '';
    return `${this.formatDate(source.startDate)} – ${this.formatDate(source.endDate)}`;
  });

  constructor(
    private reportingService: ReportingService,
    private router: Router,
    @Inject(PLATFORM_ID) platformId: Object,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngOnInit(): void {
    this.loadView('dashboard');
  }

  // ==================== NAVEGACIÓN ====================

  setActiveView(view: ReportView): void {
    this.activeView.set(view);
    this.hoveredBar.set(null);
    if (!this.hasData(view)) this.loadView(view);
  }

  onPeriodChange(): void {
    const view = this.activeView();
    // Los reportes de otras pestañas quedan obsoletos: se recargan al visitarlas.
    // Los de la pestaña activa se mantienen (atenuados) mientras llega el nuevo período.
    if (view !== 'dashboard') this.dashboard.set(null);
    if (view !== 'dashboard' && view !== 'sales') this.salesReport.set(null);
    if (view !== 'products') this.topProducts.set(null);
    if (view !== 'receivables') this.overdueReceivables.set(null);
    if (view !== 'pos-cash') this.posCashSummary.set(null);
    this.loadView(view);
  }

  onLimitChange(): void {
    this.loadView('products');
  }

  refresh(): void {
    this.loadView(this.activeView());
  }

  // ==================== CARGA ====================

  private loadView(view: ReportView): void {
    const request = { period: this.selectedPeriod };

    switch (view) {
      case 'dashboard':
        this.fetch('dashboard', this.reportingService.getExecutiveDashboard(request), d => this.dashboard.set(d));
        this.fetch('sales', this.reportingService.getSalesByPeriod(request), d => this.salesReport.set(d));
        break;
      case 'sales':
        this.fetch('sales', this.reportingService.getSalesByPeriod(request), d => this.salesReport.set(d));
        break;
      case 'products':
        this.fetch('products', this.reportingService.getTopSellingProducts({ ...request, limit: this.topProductsLimit }), d => this.topProducts.set(d));
        break;
      case 'receivables':
        this.fetch('receivables', this.reportingService.getOverdueReceivables(request), d => this.overdueReceivables.set(d));
        break;
      case 'inventory':
        this.fetch('inventory', this.reportingService.getValuedInventory(), d => this.inventory.set(d));
        break;
      case 'pos-cash':
        this.fetch('pos-cash', this.reportingService.getPosCashSummary(request), d => this.posCashSummary.set(d));
        break;
    }
  }

  private fetch<T>(key: string, source$: Observable<T>, onData: (data: T) => void): void {
    this.loading.update(s => ({ ...s, [key]: true }));
    this.errors.update(s => ({ ...s, [key]: null }));

    source$.pipe(finalize(() => this.loading.update(s => ({ ...s, [key]: false })))).subscribe({
      next: data => onData(data),
      error: err => {
        const message = err?.status === 0
          ? 'No se pudo conectar con el servidor.'
          : (typeof err?.error?.message === 'string' && err.error.message) || 'No se pudo cargar el reporte.';
        this.errors.update(s => ({ ...s, [key]: message }));
      },
    });
  }

  private hasData(view: ReportView): boolean {
    switch (view) {
      case 'dashboard': return !!this.dashboard();
      case 'sales': return !!this.salesReport();
      case 'products': return !!this.topProducts();
      case 'receivables': return !!this.overdueReceivables();
      case 'inventory': return !!this.inventory();
      case 'pos-cash': return !!this.posCashSummary();
    }
  }

  /** Clave de carga/errores de la vista activa */
  viewKey(view: ReportView = this.activeView()): string {
    return view;
  }

  isLoading(key: string): boolean {
    return !!this.loading()[key];
  }

  errorOf(key: string): string | null {
    return this.errors()[key] ?? null;
  }

  /** Primera carga (sin datos previos): se muestran skeletons */
  isFirstLoad(view: ReportView = this.activeView()): boolean {
    return this.isLoading(view) && !this.hasData(view);
  }

  /** Recarga con datos previos: se mantiene el render atenuado */
  get isRefreshing(): boolean {
    const view = this.activeView();
    return (this.isLoading(view) || (view === 'dashboard' && this.isLoading('sales'))) && this.hasData(view);
  }

  get canExport(): boolean {
    return this.hasData(this.activeView());
  }

  // ==================== EXPORTAR ====================

  exportCsv(): void {
    if (!this.isBrowser || !this.canExport) return;
    const period = this.selectedPeriod.toLowerCase();

    switch (this.activeView()) {
      case 'dashboard': {
        const d = this.dashboard()!;
        downloadCsv(`resumen-${period}.csv`, ['Indicador', 'Valor', 'Cantidad', 'Promedio', 'Tendencia %'], [
          ['Ventas', d.sales.total, d.sales.count, Math.round(d.sales.average), d.sales.trend.toFixed(1)],
          ['Compras', d.purchases.total, d.purchases.count, Math.round(d.purchases.average), d.purchases.trend.toFixed(1)],
          ['Cuentas por cobrar', d.accountsReceivable.total, '', '', ''],
          ['  Al día', d.accountsReceivable.current, '', '', ''],
          ['  Vencido', d.accountsReceivable.overdue, '', '', ''],
        ]);
        break;
      }
      case 'sales':
        downloadCsv(`ventas-${period}.csv`, ['Fecha', 'Ventas', 'Documentos', 'Ticket promedio', 'IVA', 'Neto'],
          (this.salesReport()?.data ?? []).map(r => [r.date, r.totalSales, r.invoiceCount, Math.round(r.averageTicket), Math.round(r.taxTotal), Math.round(r.netTotal)]));
        break;
      case 'products':
        downloadCsv(`productos-mas-vendidos-${period}.csv`, ['Ranking', 'Código', 'Producto', 'Cantidad', 'Ingresos', 'Precio promedio', 'Documentos'],
          (this.topProducts()?.products ?? []).map(p => [p.rank, p.productCode, p.productName, p.quantitySold, p.totalRevenue, Math.round(p.averagePrice), p.invoiceCount]));
        break;
      case 'receivables':
        downloadCsv(`cuentas-por-cobrar-${period}.csv`, ['Factura', 'Cliente', 'RUT', 'Emisión', 'Vencimiento', 'Total', 'Pagado', 'Saldo', 'Días vencido', 'Antigüedad'],
          (this.overdueReceivables()?.receivables ?? []).map(r => [r.invoiceNumber, r.customer?.name, r.customer?.rut, r.issueDate?.slice(0, 10), r.dueDate?.slice(0, 10), r.totalAmount, r.paidAmount, r.balanceDue, r.daysOverdue, this.agingLabel(r.agingCategory)]));
        break;
      case 'inventory':
        downloadCsv('inventario-valorizado.csv', ['Código', 'Producto', 'Categoría', 'Stock', 'Costo unitario', 'Valor total', 'Stock mínimo', 'Requiere reposición'],
          this.filteredInventory().map(i => [i.productCode, i.productName, i.category, i.currentStock, i.unitCost, i.totalValue, i.minimumStock, i.needsRestock ? 'Sí' : 'No']));
        break;
      case 'pos-cash': {
        const p = this.posCashSummary()!;
        downloadCsv(`caja-pos-${period}.csv`, ['Concepto', 'Monto'], [
          ['Apertura de caja', p.cash.opening],
          ['Ventas en efectivo', p.sales.cash],
          ['Ventas con tarjeta', p.sales.card],
          ['Otros medios', p.sales.other],
          ['Gastos', p.expenses.total],
          ['Efectivo esperado', p.cash.expected],
          ['Efectivo real (cierre)', p.cash.actual],
          ['Diferencia', p.cash.difference],
        ]);
        break;
      }
    }
  }

  // ==================== ACCIONES ====================

  openKardex(productId: string): void {
    this.router.navigate(['/inventory/kardex'], { queryParams: { productId } });
  }

  // ==================== FORMATO ====================

  money(value: number | null | undefined): string {
    return clp.format(Number(value) || 0);
  }

  moneyCompact(value: number | null | undefined): string {
    const n = Number(value) || 0;
    return Math.abs(n) < 1_000_000 ? clp.format(n) : clpCompact.format(n);
  }

  number(value: number | null | undefined): string {
    return num.format(Number(value) || 0);
  }

  percent(value: number | null | undefined): string {
    return `${(Number(value) || 0).toLocaleString('es-CL', { maximumFractionDigits: 1 })}%`;
  }

  formatDate(date: string | null | undefined): string {
    if (!date) return '—';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? parseLocalDate(date) : new Date(date);
    return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  trendDirection(trend: number | null | undefined): 'up' | 'down' | 'flat' {
    const t = Number(trend) || 0;
    return t > 0.05 ? 'up' : t < -0.05 ? 'down' : 'flat';
  }

  trendText(trend: number | null | undefined): string {
    const t = Number(trend) || 0;
    return `${t > 0 ? '+' : ''}${t.toLocaleString('es-CL', { maximumFractionDigits: 1 })}%`;
  }

  trendIcon(trend: number | null | undefined): any {
    const dir = this.trendDirection(trend);
    return dir === 'up' ? this.UpIcon : dir === 'down' ? this.DownIcon : this.FlatIcon;
  }

  agingLabel(category: AgingCategory | string): string {
    return AGING_CATEGORY_LABELS[category as AgingCategory] || category;
  }

  agingColor(category: AgingCategory | string): string {
    return AGING_COLORS[category as AgingCategory] || '#94a3b8';
  }

  share(value: number, max: number): number {
    return max > 0 ? Math.max(2, (value / max) * 100) : 0;
  }

  revenueShare(revenue: number): number {
    const total = this.topProducts()?.summary.totalRevenue || 0;
    return total > 0 ? (revenue / total) * 100 : 0;
  }
}
