// project-detail.component.ts
import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, ActivatedRoute } from '@angular/router';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { InputSwitchModule } from 'primeng/inputswitch';
import { ProjectsService } from '../../../services/projects/projects.service';
import { CustomersService } from '../../../services/customers/customers.service';
import { UsersService } from '../../../services/users/users.service';
import {
  ProjectResponseDto,
  TaskResponseDto,
  TimeEntryResponseDto,
  ProjectProfitabilityDto,
  CreateTaskDto,
  CreateTimeEntryDto,
  PROJECT_STATUS_LABELS,
  PROJECT_BILLING_TYPE_LABELS,
  TASK_STATUS_LABELS,
  TASK_PRIORITY_LABELS,
  canPerformAction,
  canPerformTaskAction,
  calculateTaskProgress
} from '../../../interfaces/project.interfaces';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { InputComponent } from '../../../shared/components/input/input.component';
import { SelectLibComponent, Option } from '../../../shared/components/select-lib/select-lib.component';
import {
  ArrowLeft,
  Ban,
  Briefcase,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  Clock,
  Edit,
  FileText,
  ListTodo,
  Play,
  Plus,
  TriangleAlert,
  User,
  LucideAngularModule
} from 'lucide-angular';
import { toLocalDate } from '../../../shared/utils/date.util';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { PROJECT_STATUS_BADGE, TASK_PRIORITY_BADGE, TASK_STATUS_BADGE } from '../../../shared/utils/status-badges';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { ProjectFormComponent } from '../project-form/project-form.component';

type ProjectAction = 'start' | 'complete' | 'cancel' | 'startTask' | 'completeTask';

interface ActionDialog {
  title: string;
  message: string;
  confirmText: string;
  variant: 'primary' | 'danger';
  tone: 'primary' | 'warning' | 'danger';
  askReason?: boolean;
}

@Component({
  selector: 'app-project-detail',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    InputSwitchModule,
    ButtonLibComponent,
    InputComponent,
    SelectLibComponent,
    LucideAngularModule,
    SidebarViewComponent,
    ProjectFormComponent
  ],
  templateUrl: './project-detail.component.html',
  styleUrl: './project-detail.component.scss'
})
export class ProjectDetailComponent implements OnInit {
  readonly ArrowLeftIcon = ArrowLeft;
  readonly ProjectIcon = Briefcase;
  readonly EditIcon = Edit;
  readonly StartIcon = Play;
  readonly CompleteIcon = CheckCheck;
  readonly TaskDoneIcon = CircleCheck;
  readonly CancelIcon = Ban;
  readonly PlusIcon = Plus;
  readonly ClockIcon = Clock;
  readonly TasksIcon = ListTodo;
  readonly InvoiceIcon = FileText;
  readonly AlertIcon = TriangleAlert;
  readonly ChevronIcon = ChevronRight;
  readonly CustomerIcon = User;

  readonly statusBadge = PROJECT_STATUS_BADGE;
  readonly taskStatusBadge = TASK_STATUS_BADGE;
  readonly priorityBadge = TASK_PRIORITY_BADGE;
  readonly taskStatusLabels = TASK_STATUS_LABELS as Record<string, string>;
  readonly priorityLabels = TASK_PRIORITY_LABELS as Record<string, string>;

  readonly project = signal<ProjectResponseDto | null>(null);
  readonly tasks = signal<TaskResponseDto[]>([]);
  readonly timeEntries = signal<TimeEntryResponseDto[]>([]);
  readonly profitability = signal<ProjectProfitabilityDto | null>(null);
  readonly customer = signal<any | null>(null);
  /** Nombre del responsable por id de usuario */
  readonly userNames = signal<Record<string, string>>({});

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  // ===== Acciones con confirmación =====
  readonly pendingAction = signal<{ kind: ProjectAction; task?: TaskResponseDto } | null>(null);
  readonly busy = signal(false);
  readonly actionError = signal<string | null>(null);
  reason = '';

  readonly dialogs: Record<ProjectAction, ActionDialog> = {
    start: {
      title: '¿Iniciar el proyecto?',
      message: 'Pasa a "En curso": desde ahí se registran las horas y se avanzan las tareas.',
      confirmText: 'Iniciar proyecto', variant: 'primary', tone: 'primary'
    },
    complete: {
      title: '¿Marcar el proyecto como completado?',
      message: 'Se cierra el proyecto: ya no se podrán agregar tareas ni registrar horas.',
      confirmText: 'Completar proyecto', variant: 'primary', tone: 'primary'
    },
    cancel: {
      title: '¿Cancelar el proyecto?',
      message: 'Queda cancelado y no admite más cambios. Puedes dejar el motivo para tu historial.',
      confirmText: 'Cancelar proyecto', variant: 'danger', tone: 'warning', askReason: true
    },
    startTask: {
      title: '¿Iniciar la tarea?',
      message: 'La tarea pasa a "En progreso".',
      confirmText: 'Iniciar tarea', variant: 'primary', tone: 'primary'
    },
    completeTask: {
      title: '¿Marcar la tarea como completada?',
      message: 'La tarea queda como completada.',
      confirmText: 'Completar tarea', variant: 'primary', tone: 'primary'
    },
  };

  readonly dialog = computed(() => {
    const action = this.pendingAction();
    return action ? this.dialogs[action.kind] : null;
  });

  // ===== Formularios en paneles laterales =====
  readonly editSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };
  readonly taskSidebar: SidebarConfig = { visible: false, position: 'right', size: 'medium' };
  readonly timeSidebar: SidebarConfig = { visible: false, position: 'right', size: 'medium' };

  taskForm!: FormGroup;
  timeForm!: FormGroup;
  readonly savingTask = signal(false);
  readonly savingTime = signal(false);
  readonly formError = signal<string | null>(null);

  readonly priorityOptions: Option[] = Object.entries(TASK_PRIORITY_LABELS).map(([value, label]) => ({ value, label }));
  readonly assigneeOptions = computed<Option[]>(() =>
    Object.entries(this.userNames()).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
  );
  readonly taskOptions = computed<Option[]>(() => this.tasks().map(t => ({ value: t.id, label: t.name })));

  // ===== Datos derivados =====

  readonly taskProgress = computed(() => calculateTaskProgress(this.tasks()));

  readonly estimatedHours = computed(() => Number(this.project()?.estimatedHours) || 0);
  readonly actualHours = computed(() => Number(this.project()?.actualHours) || 0);
  readonly hoursPercent = computed(() => {
    const est = this.estimatedHours();
    return est > 0 ? Math.round((this.actualHours() / est) * 100) : 0;
  });
  readonly hoursOver = computed(() => this.estimatedHours() > 0 && this.actualHours() > this.estimatedHours());

  /** Costo y margen: de la rentabilidad calculada por la API o, si no llegó, del propio proyecto */
  readonly cost = computed(() => Number(this.profitability()?.actualCost ?? this.project()?.actualCost) || 0);
  readonly margin = computed(() => {
    const p = this.profitability();
    if (p) return Number(p.profitMargin) || 0;
    return (Number(this.project()?.soldPrice) || 0) - this.cost();
  });
  readonly marginPercent = computed(() => {
    const p = this.profitability();
    if (p) return Number(p.profitMarginPercentage) || 0;
    const sold = Number(this.project()?.soldPrice) || 0;
    return sold > 0 ? (this.margin() / sold) * 100 : 0;
  });
  readonly hasCost = computed(() => this.cost() > 0);

  readonly billableHours = computed(() =>
    this.timeEntries().filter(e => e.isBillable).reduce((sum, e) => sum + (Number(e.hours) || 0), 0)
  );

  /** Días hasta la fecha límite (negativo si ya pasó); null si no tiene o ya terminó */
  readonly daysToDue = computed(() => {
    const p = this.project();
    if (!p?.dueDate || !['pending', 'in_progress', 'on_hold'].includes(p.status)) return null;
    const due = toLocalDate(p.dueDate);
    if (isNaN(due.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((due.getTime() - today.getTime()) / 86400000);
  });

  /** Días de atraso respecto de la fecha límite (0 si va en plazo o no aplica) */
  readonly lateDays = computed(() => {
    const d = this.daysToDue();
    return d !== null && d < 0 ? -d : 0;
  });

  readonly customerName = computed(() => {
    const c = this.customer();
    if (!c) return 'Cliente';
    const person = [c.firstName, c.lastName].filter(Boolean).join(' ');
    return c.businessName || person || 'Cliente';
  });

  readonly cancellationReason = computed(() => (this.project()?.metadata as any)?.cancellationReason || null);

  constructor(
    private fb: FormBuilder,
    private projectsService: ProjectsService,
    private customersService: CustomersService,
    private usersService: UsersService,
    private router: Router,
    private route: ActivatedRoute
  ) {
    this.initForms();
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.loadProject(id);
      this.loadUsers();
    }
  }

  private initForms(): void {
    this.taskForm = this.fb.group({
      name: ['', Validators.required],
      description: [''],
      assignedToUserId: [null],
      priority: ['medium'],
      estimatedHours: [null, [Validators.min(0)]],
      dueDate: ['']
    });

    this.timeForm = this.fb.group({
      taskId: [null],
      hours: [1, [Validators.required, Validators.min(0.01), Validators.max(24)]],
      workDate: [this.todayYmd(), Validators.required],
      hourlyRate: [null, [Validators.min(0)]],
      description: [''],
      isBillable: [true]
    });
  }

  // ===== Carga =====

  loadProject(id: string): void {
    this.loading.set(true);
    this.error.set(null);

    this.projectsService.getProjectById(id).subscribe({
      next: (response) => {
        this.project.set(response);
        this.tasks.set(response.tasks || []);
        this.loading.set(false);
        this.loadTimeEntries(id);
        this.loadProfitability(id);
        this.loadCustomer(response.customerId);
      },
      error: (err) => {
        this.error.set(err?.status === 404 ? 'El proyecto no existe o fue eliminado.' : apiErrorMessage(err, 'Error al cargar el proyecto'));
        this.loading.set(false);
      }
    });
  }

  private loadTimeEntries(id: string): void {
    this.projectsService.getProjectTimeEntries(id).subscribe({
      next: (entries) => this.timeEntries.set(
        [...entries].sort((a, b) => toLocalDate(b.workDate).getTime() - toLocalDate(a.workDate).getTime())
      ),
      error: () => this.timeEntries.set([])
    });
  }

  private loadProfitability(id: string): void {
    this.projectsService.getProjectProfitability(id).subscribe({
      next: (profitability) => this.profitability.set(profitability),
      error: () => this.profitability.set(null) // informativo: no bloquea la ficha
    });
  }

  private loadCustomer(customerId: string): void {
    if (!customerId) return;
    this.customersService.getCustomer(customerId).subscribe({
      next: (response) => this.customer.set(response.data),
      error: () => this.customer.set(null)
    });
  }

  private loadUsers(): void {
    this.usersService.getUsersSummary({ limit: 100, offset: 0 } as any).subscribe({
      next: (response: any) => {
        const names: Record<string, string> = {};
        (response?.data?.result || []).forEach((u: any) => { if (u.id) names[u.id] = u.fullName || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email; });
        this.userNames.set(names);
      },
      error: () => this.userNames.set({})
    });
  }

  refreshAll(): void {
    const proj = this.project();
    if (proj) this.loadProject(proj.id);
  }

  goBack(): void {
    this.router.navigate(['/projects']);
  }

  openCustomer(): void {
    const id = this.project()?.customerId;
    if (id) this.router.navigate(['/customers', id]);
  }

  openInvoice(): void {
    const id = this.project()?.invoiceId;
    if (id) this.router.navigate(['/invoices', id]);
  }

  // ===== Edición del proyecto =====

  editProject(): void {
    if (this.project()) this.editSidebar.visible = true;
  }

  closeEditor(): void {
    this.editSidebar.visible = false;
  }

  onFormSaved(id: string): void {
    this.closeEditor();
    this.loadProject(id);
  }

  // ===== Acciones con confirmación =====

  ask(kind: ProjectAction, task?: TaskResponseDto): void {
    this.reason = '';
    this.actionError.set(null);
    this.pendingAction.set({ kind, task });
  }

  closeDialog(): void {
    if (!this.busy()) this.pendingAction.set(null);
  }

  confirmAction(): void {
    const proj = this.project();
    const action = this.pendingAction();
    if (!proj || !action || this.busy()) return;

    const reason = this.reason.trim() || undefined;
    const calls: Record<ProjectAction, () => Observable<unknown>> = {
      start: () => this.projectsService.startProject(proj.id),
      complete: () => this.projectsService.completeProject(proj.id),
      cancel: () => this.projectsService.cancelProject(proj.id, { reason }),
      startTask: () => this.projectsService.startTask(action.task!.id),
      completeTask: () => this.projectsService.completeTask(action.task!.id),
    };

    this.busy.set(true);
    calls[action.kind]().subscribe({
      next: () => {
        this.busy.set(false);
        this.pendingAction.set(null);
        this.refreshAll();
      },
      error: (error) => {
        this.busy.set(false);
        this.pendingAction.set(null);
        this.actionError.set(apiErrorMessage(error, 'No se pudo completar la acción'));
      }
    });
  }

  // ===== Tareas =====

  openTaskForm(): void {
    this.taskForm.reset({ name: '', description: '', assignedToUserId: null, priority: 'medium', estimatedHours: null, dueDate: '' });
    this.formError.set(null);
    this.taskSidebar.visible = true;
  }

  closeTaskForm(): void {
    this.taskSidebar.visible = false;
  }

  submitTask(): void {
    const proj = this.project();
    if (!proj || this.savingTask()) return;

    if (this.taskForm.invalid) {
      this.taskForm.markAllAsTouched();
      this.formError.set('Ponle un nombre a la tarea.');
      return;
    }

    const v = this.taskForm.value;
    const dto: CreateTaskDto = {
      name: String(v.name).trim(),
      description: String(v.description || '').trim() || undefined,
      assignedToUserId: v.assignedToUserId || undefined,
      priority: v.priority || undefined,
      estimatedHours: v.estimatedHours ? Number(v.estimatedHours) : undefined,
      dueDate: v.dueDate || undefined
    };

    this.savingTask.set(true);
    this.formError.set(null);
    this.projectsService.createTask(proj.id, dto).subscribe({
      next: () => {
        this.savingTask.set(false);
        this.closeTaskForm();
        this.refreshAll();
      },
      error: (error) => {
        this.savingTask.set(false);
        this.formError.set(apiErrorMessage(error, 'No se pudo crear la tarea'));
      }
    });
  }

  canStartTask(task: TaskResponseDto): boolean {
    return this.canPerformAction('addTask') && canPerformTaskAction(task.status, 'start');
  }

  canCompleteTask(task: TaskResponseDto): boolean {
    return this.canPerformAction('addTask') && canPerformTaskAction(task.status, 'complete');
  }

  isTaskLate(task: TaskResponseDto): boolean {
    if (!task.dueDate || task.status === 'done') return false;
    const due = toLocalDate(task.dueDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return !isNaN(due.getTime()) && due.getTime() < today.getTime();
  }

  taskHoursPercent(task: TaskResponseDto): number {
    const est = Number(task.estimatedHours) || 0;
    return est > 0 ? Math.round(((Number(task.actualHours) || 0) / est) * 100) : 0;
  }

  taskTitle(taskId: string | null): string {
    return taskId ? (this.tasks().find(t => t.id === taskId)?.name || '—') : '—';
  }

  // ===== Horas =====

  openTimeForm(): void {
    this.timeForm.reset({ taskId: null, hours: 1, workDate: this.todayYmd(), hourlyRate: null, description: '', isBillable: true });
    this.formError.set(null);
    this.timeSidebar.visible = true;
  }

  closeTimeForm(): void {
    this.timeSidebar.visible = false;
  }

  submitTime(): void {
    const proj = this.project();
    if (!proj || this.savingTime()) return;

    if (this.timeForm.invalid) {
      this.timeForm.markAllAsTouched();
      this.formError.set('Revisa las horas (entre 0,01 y 24) y la fecha.');
      return;
    }

    const v = this.timeForm.value;
    const dto: CreateTimeEntryDto = {
      projectId: proj.id,
      taskId: v.taskId || undefined,
      hours: Number(v.hours),
      workDate: v.workDate,
      description: String(v.description || '').trim() || undefined,
      hourlyRate: v.hourlyRate ? Number(v.hourlyRate) : undefined,
      isBillable: !!v.isBillable
    };

    this.savingTime.set(true);
    this.formError.set(null);
    this.projectsService.createTimeEntry(dto).subscribe({
      next: () => {
        this.savingTime.set(false);
        this.closeTimeForm();
        this.refreshAll();
      },
      error: (error) => {
        this.savingTime.set(false);
        this.formError.set(apiErrorMessage(error, 'No se pudieron registrar las horas'));
      }
    });
  }

  // ===== Permisos y utilidades =====

  canPerformAction(action: 'edit' | 'start' | 'complete' | 'cancel' | 'addTask' | 'addTime'): boolean {
    const proj = this.project();
    return proj ? canPerformAction(proj.status, action) : false;
  }

  getStatusLabel(status: string): string {
    return PROJECT_STATUS_LABELS[status as keyof typeof PROJECT_STATUS_LABELS] || status;
  }

  getBillingTypeLabel(type: string): string {
    return PROJECT_BILLING_TYPE_LABELS[type as keyof typeof PROJECT_BILLING_TYPE_LABELS] || type;
  }

  userName(userId: string | null | undefined): string {
    return userId ? (this.userNames()[userId] || 'Usuario') : 'Sin asignar';
  }

  initials(name: string): string {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  }

  hours(value: number | string | null | undefined): string {
    const n = Number(value) || 0;
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  }

  private todayYmd(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  formatDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    const d = toLocalDate(date);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('es-CL', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  formatShortDate(date: Date | string | null | undefined): string {
    if (!date) return '—';
    const d = toLocalDate(date);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('es-CL', { year: 'numeric', month: '2-digit', day: '2-digit' });
  }

  formatCurrency(amount: number | string | null | undefined): string {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      minimumFractionDigits: 0
    }).format(Number(amount) || 0);
  }
}
