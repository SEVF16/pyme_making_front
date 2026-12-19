import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { TooltipModule } from 'primeng/tooltip';
import {
  Banknote, ChevronLeft, ChevronRight, CircleCheck, Clock, CreditCard, Landmark, Lock, LucideAngularModule, Plus,
  Receipt, RefreshCw, Store, TriangleAlert, Wallet
} from 'lucide-angular';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';

import { POSSessionsService } from '../../../services/pos/pos-sessions.service';
import {
  POSSessionResponseDto,
  POSSessionStatus,
  POS_SESSION_STATUS_LABELS,
} from '../../../interfaces/pos.interfaces';
import { CustomDataTableComponent } from '../../../shared/components/data-table/custom-data-table.component';
import { TableColumn, TableConfig } from '../../../shared/components/data-table/models/data-table.models';

type StatusFilter = 'ALL' | POSSessionStatus;

interface SessionStats {
  totalSessions: number;
  openSessions: number;
  closedSessions: number;
  sessionsWithDiscrepancy: number;
  totalRevenue: number;
  totalTransactions: number;
  totalDiscrepancy: number;
}

const clp = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });

const STATUS_BADGE: Record<POSSessionStatus, string> = {
  [POSSessionStatus.OPEN]: 'success',
  [POSSessionStatus.CLOSED]: 'neutral',
  [POSSessionStatus.CLOSED_WITH_DISCREPANCY]: 'warning',
};

@Component({
  selector: 'app-pos-sessions',
  standalone: true,
  imports: [CommonModule, RouterModule, TooltipModule, LucideAngularModule, CustomDataTableComponent],
  templateUrl: './pos-sessions.component.html',
  styleUrl: './pos-sessions.component.scss'
})
export class POSSessionsComponent implements OnInit {
  readonly StoreIcon = Store;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly LockIcon = Lock;
  readonly SalesIcon = Receipt;
  readonly WalletIcon = Wallet;
  readonly CashIcon = Banknote;
  readonly CardIcon = CreditCard;
  readonly TransferIcon = Landmark;
  readonly OpenIcon = Clock;
  readonly OkIcon = CircleCheck;
  readonly AlertIcon = TriangleAlert;
  readonly PrevIcon = ChevronLeft;
  readonly NextIcon = ChevronRight;

  readonly pageSize = 20;
  readonly POSSessionStatusDiscrepancy = POSSessionStatus.CLOSED_WITH_DISCREPANCY;

  readonly sessions = signal<POSSessionResponseDto[]>([]);
  readonly openSessions = signal<POSSessionResponseDto[]>([]);
  readonly stats = signal<SessionStats | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly status = signal<StatusFilter>('ALL');
  readonly page = signal(1);
  readonly hasNext = signal(false);

  readonly statusFilters: { value: StatusFilter; label: string }[] = [
    { value: 'ALL', label: 'Todas' },
    { value: POSSessionStatus.OPEN, label: 'Abiertas' },
    { value: POSSessionStatus.CLOSED, label: 'Cerradas' },
    { value: POSSessionStatus.CLOSED_WITH_DISCREPANCY, label: 'Con diferencia' },
  ];

  readonly columns: TableColumn[] = [
    { field: 'sessionNumber', header: 'Sesión', template: 'nameWithSubtitle', subtitle: 'posTerminalName' },
    { field: 'statusHtml', header: 'Estado', customRender: (row) => row.statusHtml },
    { field: 'openedLabel', header: 'Apertura', template: 'nameWithSubtitle', subtitle: 'openedByName' },
    { field: 'closedLabel', header: 'Cierre', template: 'nameWithSubtitle', subtitle: 'closedByLabel' },
    { field: 'salesLabel', header: 'Ventas', template: 'nameWithSubtitle', subtitle: 'txLabel' },
    { field: 'differenceHtml', header: 'Diferencia de caja', customRender: (row) => row.differenceHtml },
    {
      field: 'actions',
      header: '',
      width: '110px',
      align: 'center',
      actions: [
        {
          label: 'Cerrar caja',
          icon: 'lock',
          severity: 'warning',
          tooltip: 'Cerrar caja',
          visible: (row) => row.status === POSSessionStatus.OPEN,
          command: (row) => this.router.navigate(['/pos/sessions', row.id, 'close']),
        },
        {
          label: 'Ver ventas',
          icon: 'receipt',
          severity: 'primary',
          tooltip: 'Ver ventas de la sesión',
          command: (row) => this.viewSales(row),
        },
      ],
    },
  ];

  readonly tableConfig: TableConfig = {
    showPaginator: false,
    dataKey: 'id',
    emptyMessage: 'No hay sesiones de caja con este filtro',
  };

  readonly rows = computed(() =>
    this.sessions().map(s => {
      const diff = Number(s.cashDiscrepancy) || 0;
      const isOpen = s.status === POSSessionStatus.OPEN;
      const diffClass = isOpen ? 'neutral' : diff === 0 ? 'success' : diff < 0 ? 'danger' : 'warning';
      const diffText = isOpen ? 'Se calcula al cerrar' : diff === 0 ? 'Cuadrada' : `${diff < 0 ? 'Faltante' : 'Sobrante'} ${clp.format(Math.abs(diff))}`;
      return {
        ...s,
        posTerminalName: s.posTerminalName || s.posTerminalId,
        statusHtml: `<span class="badge with-dot ${STATUS_BADGE[s.status] || 'neutral'}">${POS_SESSION_STATUS_LABELS[s.status] || s.status}</span>`,
        openedLabel: this.formatDate(s.openedAt),
        openedByName: s.openedByName ? `por ${s.openedByName}` : '',
        closedLabel: s.closedAt ? this.formatDate(s.closedAt) : 'En curso',
        closedByLabel: s.closedByName ? `por ${s.closedByName}` : '',
        salesLabel: clp.format(Number(s.totalSales) || 0),
        txLabel: `${s.transactionCount || 0} venta${s.transactionCount === 1 ? '' : 's'}`,
        differenceHtml: `<span class="badge ${diffClass}">${diffText}</span>`,
      };
    })
  );

  constructor(
    private sessionsService: POSSessionsService,
    readonly router: Router,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(page: number = this.page()): void {
    this.loading.set(true);
    this.error.set(null);

    const query: any = { page, limit: this.pageSize };
    if (this.status() !== 'ALL') query.status = this.status();

    forkJoin({
      list: this.sessionsService.list(query),
      open: this.sessionsService.getOpenSessions().pipe(catchError(() => of([] as POSSessionResponseDto[]))),
      stats: this.sessionsService.getSessionsStats().pipe(catchError(() => of(null))),
    })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ list, open, stats }) => {
          this.sessions.set(list.data || []);
          this.page.set(page);
          this.hasNext.set(list.pagination?.totalPages > page);
          this.openSessions.set(open || []);
          this.stats.set(stats ? this.normalizeStats(stats) : null);
        },
        error: err => {
          this.error.set(err?.status === 0 ? 'No se pudo conectar con el servidor.' : 'No se pudieron cargar las sesiones de caja.');
        },
      });
  }

  setStatus(value: StatusFilter): void {
    this.status.set(value);
    this.load(1);
  }

  prevPage(): void {
    if (this.page() > 1) this.load(this.page() - 1);
  }

  nextPage(): void {
    if (this.hasNext()) this.load(this.page() + 1);
  }

  viewSales(session: POSSessionResponseDto): void {
    this.router.navigate(['/pos/sales'], {
      queryParams: { sessionId: session.id, session: session.sessionNumber },
    });
  }

  closeSession(session: POSSessionResponseDto): void {
    this.router.navigate(['/pos/sessions', session.id, 'close']);
  }

  money(value: number | null | undefined): string {
    return clp.format(Number(value) || 0);
  }

  formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    return new Date(date).toLocaleString('es-CL', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  /** Tiempo transcurrido desde la apertura (ej: "3 h 20 min", "334 días") */
  elapsed(date: Date | string): string {
    const ms = Date.now() - new Date(date).getTime();
    const minutes = Math.floor(ms / 60000);
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 48) return `${hours} h ${minutes % 60} min`;
    return `${Math.floor(hours / 24)} días`;
  }

  /** Las cajas abiertas por más de un día suelen ser un olvido de cierre */
  isStale(session: POSSessionResponseDto): boolean {
    return Date.now() - new Date(session.openedAt).getTime() > 24 * 3600 * 1000;
  }

  private normalizeStats(raw: any): SessionStats {
    return {
      totalSessions: Number(raw?.totalSessions) || 0,
      openSessions: Number(raw?.openSessions) || 0,
      closedSessions: Number(raw?.closedSessions) || 0,
      sessionsWithDiscrepancy: Number(raw?.sessionsWithDiscrepancy) || 0,
      totalRevenue: Number(raw?.totalRevenue) || 0,
      totalTransactions: Number(raw?.totalTransactions) || 0,
      totalDiscrepancy: Number(raw?.totalDiscrepancy) || 0,
    };
  }
}
