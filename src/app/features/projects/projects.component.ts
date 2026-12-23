// projects.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ProjectsService } from '../../services/projects/projects.service';
import { CustomersService } from '../../services/customers/customers.service';
import {
  ProjectResponseDto,
  ProjectStatus,
  PROJECT_STATUS_LABELS,
  PROJECT_BILLING_TYPE_LABELS,
} from '../../interfaces/project.interfaces';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { Briefcase, Plus, RefreshCw, Search, TriangleAlert, LucideAngularModule } from 'lucide-angular';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { toLocalDate } from '../../shared/utils/date.util';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { PROJECT_STATUS_BADGE, escapeHtml, statusBadgeHtml } from '../../shared/utils/status-badges';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { ProjectFormComponent } from './project-form/project-form.component';

/** Proyectos que siguen abiertos: dependen de una fecha límite */
const OPEN_STATUSES: ProjectStatus[] = ['pending', 'in_progress', 'on_hold'];

@Component({
  selector: 'app-projects',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    CustomDataTableComponent,
    ButtonLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    ProjectFormComponent
  ],
  templateUrl: './projects.component.html',
  styleUrl: './projects.component.scss'
})
export class ProjectsComponent implements OnInit {
  readonly ProjectIcon = Briefcase;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly SearchIcon = Search;
  readonly AlertIcon = TriangleAlert;

  readonly projects = signal<ProjectResponseDto[]>([]);
  /** Nombre del cliente por id (la API de proyectos solo entrega el id) */
  readonly customerNames = signal<Record<string, string>>({});
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly search = signal('');
  readonly status = signal<ProjectStatus | ''>('');

  private readonly allFilters: { value: ProjectStatus | ''; label: string }[] = [
    { value: '', label: 'Todos' },
    { value: 'pending', label: 'Pendientes' },
    { value: 'in_progress', label: 'En curso' },
    { value: 'on_hold', label: 'En pausa' },
    { value: 'completed', label: 'Completados' },
    { value: 'billed', label: 'Facturados' },
    { value: 'cancelled', label: 'Cancelados' },
  ];

  readonly statusCounts = computed(() => {
    const counts: Record<string, number> = { '': this.projects().length };
    this.projects().forEach(p => { counts[p.status] = (counts[p.status] || 0) + 1; });
    return counts;
  });

  /** Se ocultan los estados sin proyectos (excepto Todos y los habituales) */
  readonly statusFilters = computed(() =>
    this.allFilters.filter(f => ['', 'pending', 'in_progress', 'completed', 'cancelled'].includes(f.value) || (this.statusCounts()[f.value] || 0) > 0)
  );

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.status();
    const names = this.customerNames();
    return this.projects().filter(p =>
      (!status || p.status === status) &&
      (!term || [p.name, names[p.customerId], p.contactPerson, p.product?.name].some(v => (v || '').toLowerCase().includes(term)))
    );
  });

  /** Indicadores (sin contar los cancelados) */
  readonly kpis = computed(() => {
    const live = this.projects().filter(p => p.status !== 'cancelled');
    const open = live.filter(p => OPEN_STATUSES.includes(p.status));
    const estimated = open.reduce((sum, p) => sum + (Number(p.estimatedHours) || 0), 0);
    const soon = open.filter(p => {
      const d = this.daysToDue(p);
      return d !== null && d >= 0 && d <= 7;
    }).length;
    return {
      active: this.projects().filter(p => p.status === 'in_progress').length,
      pending: this.projects().filter(p => p.status === 'pending').length,
      completed: this.projects().filter(p => ['completed', 'billed'].includes(p.status)).length,
      sold: live.reduce((sum, p) => sum + (Number(p.soldPrice) || 0), 0),
      projects: live.length,
      hours: live.reduce((sum, p) => sum + (Number(p.actualHours) || 0), 0),
      estimatedOpen: estimated,
      late: open.filter(p => (this.daysToDue(p) ?? 0) < 0).length,
      soon,
    };
  });

  /** Panel lateral de creación */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'name',
      header: 'Proyecto',
      customRender: (row: ProjectResponseDto) =>
        `<span class="cell-title">${escapeHtml(row.name)}</span>` +
        `<span class="cell-sub d-block">${escapeHtml(this.customerNames()[row.customerId] || 'Cliente sin nombre')}</span>`
    },
    {
      field: 'billingType',
      header: 'Facturación',
      width: '190px',
      customRender: (row: ProjectResponseDto) =>
        `<span>${PROJECT_BILLING_TYPE_LABELS[row.billingType] || row.billingType}</span>` +
        `<span class="cell-sub d-block num">${this.formatCurrency(row.soldPrice)}</span>`
    },
    {
      field: 'actualHours',
      header: 'Avance de horas',
      width: '200px',
      customRender: (row: ProjectResponseDto) => this.hoursHtml(row)
    },
    {
      field: 'dueDate',
      header: 'Fecha límite',
      width: '160px',
      customRender: (row: ProjectResponseDto) => this.dueHtml(row)
    },
    {
      field: 'status',
      header: 'Estado',
      width: '140px',
      customRender: (row: ProjectResponseDto) =>
        statusBadgeHtml(PROJECT_STATUS_LABELS[row.status] || row.status, PROJECT_STATUS_BADGE[row.status])
    },
    {
      field: 'actions',
      header: 'Acciones',
      width: '100px',
      align: 'center',
      actions: [
        {
          label: 'Ver',
          icon: 'eye',
          severity: 'info',
          tooltip: 'Ver ficha',
          command: (row: ProjectResponseDto) => this.viewProject(row)
        }
      ]
    }
  ]);

  readonly tableConfig = signal<TableConfig>({
    showPaginator: true,
    rows: 10,
    rowsPerPageOptions: [5, 10, 25, 50],
    responsive: true,
    dataKey: 'id',
    emptyMessage: 'No hay proyectos con este filtro',
    tableStyleClass: 'table-hover'
  });

  constructor(
    private projectsService: ProjectsService,
    private customersService: CustomersService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.loadProjects();

    // Accesos directos: ?new=1 abre el formulario de creación
    if (this.route.snapshot.queryParamMap.get('new') === '1') {
      this.createNewProject();
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  loadProjects(): void {
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      projects: this.projectsService.getProjects(),
      customers: this.customersService.getCustomers({ limit: 100, offset: 0 } as any).pipe(
        catchError(() => of(null))
      ),
    }).subscribe({
      next: ({ projects, customers }) => {
        const names: Record<string, string> = {};
        const list: any[] = (customers as any)?.data?.result || [];
        list.forEach(c => { names[c.id] = c.fullName || [c.firstName, c.lastName].filter(Boolean).join(' '); });
        this.customerNames.set(names);
        this.projects.set(projects || []);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'Error al cargar los proyectos'));
        this.loading.set(false);
      }
    });
  }

  setStatus(status: ProjectStatus | ''): void {
    this.status.set(status);
  }

  viewProject(project: ProjectResponseDto): void {
    this.router.navigate(['/projects', project.id]);
  }

  createNewProject(): void {
    this.formSidebar.visible = true;
  }

  closeForm(): void {
    this.formSidebar.visible = false;
  }

  /** Registro creado: se abre su ficha */
  onFormSaved(id: string): void {
    this.closeForm();
    this.router.navigate(['/projects', id]);
  }

  // ===== CELDAS =====

  /** Días hasta la fecha límite (negativo si ya pasó); null si no tiene */
  private daysToDue(project: ProjectResponseDto): number | null {
    if (!project.dueDate) return null;
    const due = toLocalDate(project.dueDate);
    if (isNaN(due.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((due.getTime() - today.getTime()) / 86400000);
  }

  private hoursHtml(project: ProjectResponseDto): string {
    const actual = Number(project.actualHours) || 0;
    const estimated = Number(project.estimatedHours) || 0;
    const tasks = project.tasks || [];
    const done = tasks.filter(t => t.status === 'done').length;
    const tasksLine = tasks.length ? `<span class="cell-sub d-block">${done}/${tasks.length} tareas</span>` : '';

    if (!estimated) {
      return `<span class="num">${this.hours(actual)} h</span>${tasksLine}`;
    }
    const pct = Math.round((actual / estimated) * 100);
    const state = actual > estimated ? 'over' : pct >= 100 ? 'done' : actual === 0 ? 'empty' : '';
    return `<div class="cell-meter ${state}"><span class="cell-meter-track"><span class="cell-meter-fill pct-${Math.min(100, pct)}"></span></span>` +
      `<span class="cell-meter-label">${pct}%</span></div>` +
      `<span class="cell-sub d-block">${this.hours(actual)} de ${this.hours(estimated)} h</span>${tasksLine}`;
  }

  private dueHtml(project: ProjectResponseDto): string {
    if (project.status === 'completed' || project.status === 'billed') {
      return project.completedDate ? `${this.formatDate(project.completedDate)}<span class="cell-sub d-block">Completado</span>` : this.formatDate(project.dueDate);
    }
    if (!project.dueDate) return '<span class="cell-sub">Sin fecha</span>';
    const date = this.formatDate(project.dueDate);
    if (project.status === 'cancelled') return date;
    const days = this.daysToDue(project);
    if (days === null) return date;
    if (days < 0) return `${date}<span class="cell-sub d-block pd-out">Atrasado ${-days} ${days === -1 ? 'día' : 'días'}</span>`;
    if (days === 0) return `${date}<span class="cell-sub d-block pd-out">Vence hoy</span>`;
    return `${date}<span class="cell-sub d-block">${days <= 30 ? `En ${days} ${days === 1 ? 'día' : 'días'}` : `En ${Math.round(days / 30)} meses`}</span>`;
  }

  // ===== UTILIDADES =====

  private hours(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  formatDate(date: Date | string | null): string {
    if (!date) return '—';
    return toLocalDate(date).toLocaleDateString('es-CL', { year: 'numeric', month: '2-digit', day: '2-digit' });
  }

  formatCurrency(amount: number | string | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', minimumFractionDigits: 0 }).format(Number(amount) || 0);
  }
}
