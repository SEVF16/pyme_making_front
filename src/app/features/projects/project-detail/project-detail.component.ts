// project-detail.component.ts
import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, ActivatedRoute } from '@angular/router';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { ProjectsService } from '../../../services/projects/projects.service';
import {
  ProjectResponseDto,
  TaskResponseDto,
  TimeEntryResponseDto,
  ProjectSummaryDto,
  ProjectProfitabilityDto,
  CreateTaskDto,
  CreateTimeEntryDto,
  PROJECT_STATUS_LABELS,
  PROJECT_STATUS_COLORS,
  PROJECT_BILLING_TYPE_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUS_COLORS,
  TASK_PRIORITY_LABELS,
  TASK_PRIORITY_COLORS,
  canPerformAction,
  canPerformTaskAction,
  calculateTaskProgress,
  getProfitabilityColor
} from '../../../interfaces/project.interfaces';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { ButtonConfig } from '../../../shared/components/buttonlib/interfaces/button.interface';
import { InputComponent } from '../../../shared/components/input/input.component';
import { SelectLibComponent, Option } from '../../../shared/components/select-lib/select-lib.component';
import {
  Edit,
  ArrowLeft,
  PlayCircle,
  CheckCircle,
  XCircle,
  Plus,
  Clock,
  ListTodo,
  BarChart3,
  LucideAngularModule
} from 'lucide-angular';
import { toLocalDate } from '../../../shared/utils/date.util';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { ProjectFormComponent } from '../project-form/project-form.component';

type DetailTab = 'info' | 'tasks' | 'time' | 'summary';

@Component({
  selector: 'app-project-detail',
  standalone: true,
  imports: [
    SidebarViewComponent,
    ProjectFormComponent,
    CommonModule,
    ReactiveFormsModule,
    ButtonLibComponent,
    InputComponent,
    SelectLibComponent,
    LucideAngularModule
  ],
  templateUrl: './project-detail.component.html',
  styleUrl: './project-detail.component.scss'
})
export class ProjectDetailComponent implements OnInit {
  readonly EditIcon = Edit;
  readonly ArrowLeftIcon = ArrowLeft;
  readonly PlayCircleIcon = PlayCircle;
  readonly CheckCircleIcon = CheckCircle;
  readonly XCircleIcon = XCircle;
  readonly PlusIcon = Plus;
  readonly ClockIcon = Clock;
  readonly ListTodoIcon = ListTodo;
  readonly BarChart3Icon = BarChart3;

  project = signal<ProjectResponseDto | null>(null);
  tasks = signal<TaskResponseDto[]>([]);
  timeEntries = signal<TimeEntryResponseDto[]>([]);
  summary = signal<ProjectSummaryDto | null>(null);
  profitability = signal<ProjectProfitabilityDto | null>(null);

  loading = signal<boolean>(false);
  error = signal<string | null>(null);
  activeTab = signal<DetailTab>('info');

  showTaskForm = signal<boolean>(false);
  showTimeForm = signal<boolean>(false);

  taskForm!: FormGroup;
  timeForm!: FormGroup;

  priorityOptions = signal<Option[]>(
    Object.entries(TASK_PRIORITY_LABELS).map(([value, label]) => ({ value, label }))
  );

  taskOptions = signal<Option[]>([]);

  backButtonConfig: ButtonConfig = {
    variant: 'outline',
    size: 'md',
    icon: this.ArrowLeftIcon,
    text: 'Volver',
    iconPosition: 'left'
  };

  startButtonConfig: ButtonConfig = {
    variant: 'primary',
    size: 'md',
    icon: this.PlayCircleIcon,
    text: 'Iniciar Proyecto',
    iconPosition: 'left'
  };

  completeButtonConfig: ButtonConfig = {
    variant: 'primary',
    size: 'md',
    icon: this.CheckCircleIcon,
    text: 'Completar Proyecto',
    iconPosition: 'left'
  };

  cancelButtonConfig: ButtonConfig = {
    variant: 'outline',
    size: 'md',
    icon: this.XCircleIcon,
    text: 'Cancelar Proyecto',
    iconPosition: 'left'
  };

  addTaskButtonConfig: ButtonConfig = {
    variant: 'outline',
    size: 'sm',
    icon: this.PlusIcon,
    text: 'Nueva Tarea',
    iconPosition: 'left'
  };

  addTimeButtonConfig: ButtonConfig = {
    variant: 'outline',
    size: 'sm',
    icon: this.PlusIcon,
    text: 'Registrar Tiempo',
    iconPosition: 'left'
  };

  saveTaskButtonConfig: ButtonConfig = {
    variant: 'primary',
    size: 'md',
    text: 'Guardar Tarea',
    iconPosition: 'left'
  };

  saveTimeButtonConfig: ButtonConfig = {
    variant: 'primary',
    size: 'md',
    text: 'Guardar Registro',
    iconPosition: 'left'
  };

  constructor(
    private fb: FormBuilder,
    private projectsService: ProjectsService,
    private router: Router,
    private route: ActivatedRoute
  ) {
    this.initForms();
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.loadProject(id);
    }
  }

  initForms(): void {
    this.taskForm = this.fb.group({
      name: ['', Validators.required],
      description: [''],
      priority: ['medium'],
      estimatedHours: [null, [Validators.min(0)]],
      dueDate: ['']
    });

    const today = new Date().toISOString().split('T')[0];
    this.timeForm = this.fb.group({
      taskId: [''],
      hours: [1, [Validators.required, Validators.min(0.01), Validators.max(24)]],
      workDate: [today, Validators.required],
      description: [''],
      hourlyRate: [null, [Validators.min(0)]],
      isBillable: [true]
    });
  }

  loadProject(id: string): void {
    this.loading.set(true);
    this.error.set(null);

    this.projectsService.getProjectById(id).subscribe({
      next: (response) => {
        this.project.set(response);
        this.tasks.set(response.tasks || []);
        this.timeEntries.set(response.timeEntries || []);
        this.taskOptions.set(
          (response.tasks || []).map(t => ({ value: t.id, label: t.name }))
        );
        this.loading.set(false);
        this.loadSummary(id);
        this.loadProfitability(id);
      },
      error: () => {
        this.error.set('Error al cargar el proyecto');
        this.loading.set(false);
      }
    });
  }

  loadTasks(): void {
    const proj = this.project();
    if (!proj) return;
    this.projectsService.getProjectTasks(proj.id).subscribe({
      next: (tasks) => {
        this.tasks.set(tasks);
        this.taskOptions.set(tasks.map(t => ({ value: t.id, label: t.name })));
      }
    });
  }

  loadTimeEntries(): void {
    const proj = this.project();
    if (!proj) return;
    this.projectsService.getProjectTimeEntries(proj.id).subscribe({
      next: (entries) => this.timeEntries.set(entries)
    });
  }

  loadSummary(id: string): void {
    this.projectsService.getProjectSummary(id).subscribe({
      next: (summary) => this.summary.set(summary),
      error: () => {
        // El resumen es informativo; no bloquea el detalle si falla
      }
    });
  }

  loadProfitability(id: string): void {
    this.projectsService.getProjectProfitability(id).subscribe({
      next: (profitability) => this.profitability.set(profitability),
      error: () => {
        // La rentabilidad es informativa; no bloquea el detalle si falla
      }
    });
  }

  refreshAll(): void {
    const proj = this.project();
    if (!proj) return;
    this.loadProject(proj.id);
  }

  setTab(tab: DetailTab): void {
    this.activeTab.set(tab);
  }

  goBack(): void {
    this.router.navigate(['/projects']);
  }

  /** Panel lateral de edición */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  editProject(): void {
    if (this.project()) {
      this.formSidebar.visible = true;
    }
  }

  closeForm(): void {
    this.formSidebar.visible = false;
  }

  onFormSaved(id: string): void {
    this.closeForm();
    this.loadProject(id);
  }

  // ===== WORKFLOW =====

  startProject(): void {
    const proj = this.project();
    if (!proj) return;
    if (!confirm(`¿Está seguro de iniciar el proyecto "${proj.name}"?`)) return;

    this.projectsService.startProject(proj.id).subscribe({
      next: () => this.refreshAll(),
      error: (error) => alert(error.error?.message || error.message || 'Error al iniciar el proyecto')
    });
  }

  completeProject(): void {
    const proj = this.project();
    if (!proj) return;
    if (!confirm(`¿Está seguro de completar el proyecto "${proj.name}"?`)) return;

    this.projectsService.completeProject(proj.id).subscribe({
      next: () => this.refreshAll(),
      error: (error) => alert(error.error?.message || error.message || 'Error al completar el proyecto')
    });
  }

  cancelProject(): void {
    const proj = this.project();
    if (!proj) return;

    const reason = prompt('Razón de la cancelación (opcional):');
    if (reason === null) return;

    this.projectsService.cancelProject(proj.id, { reason: reason || undefined }).subscribe({
      next: () => this.refreshAll(),
      error: (error) => alert(error.error?.message || error.message || 'Error al cancelar el proyecto')
    });
  }

  // ===== TASKS =====

  toggleTaskForm(): void {
    this.showTaskForm.update(v => !v);
    if (this.showTaskForm()) {
      this.taskForm.reset({ priority: 'medium' });
    }
  }

  submitTask(): void {
    const proj = this.project();
    if (!proj) return;

    if (this.taskForm.invalid) {
      this.taskForm.markAllAsTouched();
      alert('Por favor complete los campos requeridos de la tarea');
      return;
    }

    const formValue = this.taskForm.value;
    const dto: CreateTaskDto = {
      name: formValue.name,
      description: formValue.description || undefined,
      priority: formValue.priority || undefined,
      estimatedHours: formValue.estimatedHours ? parseFloat(formValue.estimatedHours) : undefined,
      dueDate: formValue.dueDate || undefined
    };

    this.projectsService.createTask(proj.id, dto).subscribe({
      next: () => {
        this.showTaskForm.set(false);
        this.loadTasks();
      },
      error: (error) => alert(error.error?.message || error.message || 'Error al crear la tarea')
    });
  }

  startTask(task: TaskResponseDto): void {
    if (!confirm(`¿Iniciar la tarea "${task.name}"?`)) return;

    this.projectsService.startTask(task.id).subscribe({
      next: () => this.loadTasks(),
      error: (error) => alert(error.error?.message || error.message || 'Error al iniciar la tarea')
    });
  }

  completeTask(task: TaskResponseDto): void {
    if (!confirm(`¿Marcar como completada la tarea "${task.name}"?`)) return;

    this.projectsService.completeTask(task.id).subscribe({
      next: () => this.loadTasks(),
      error: (error) => alert(error.error?.message || error.message || 'Error al completar la tarea')
    });
  }

  canStartTask(task: TaskResponseDto): boolean {
    return canPerformTaskAction(task.status, 'start');
  }

  canCompleteTask(task: TaskResponseDto): boolean {
    return canPerformTaskAction(task.status, 'complete');
  }

  // ===== TIME ENTRIES =====

  toggleTimeForm(): void {
    this.showTimeForm.update(v => !v);
    if (this.showTimeForm()) {
      const today = new Date().toISOString().split('T')[0];
      this.timeForm.reset({ hours: 1, workDate: today, isBillable: true });
    }
  }

  submitTime(): void {
    const proj = this.project();
    if (!proj) return;

    if (this.timeForm.invalid) {
      this.timeForm.markAllAsTouched();
      alert('Por favor complete los campos requeridos del registro de tiempo');
      return;
    }

    const formValue = this.timeForm.value;
    const dto: CreateTimeEntryDto = {
      projectId: proj.id,
      taskId: formValue.taskId || undefined,
      hours: parseFloat(formValue.hours),
      workDate: formValue.workDate,
      description: formValue.description || undefined,
      hourlyRate: formValue.hourlyRate ? parseFloat(formValue.hourlyRate) : undefined,
      isBillable: formValue.isBillable
    };

    this.projectsService.createTimeEntry(dto).subscribe({
      next: () => {
        this.showTimeForm.set(false);
        this.loadTimeEntries();
        this.loadSummary(proj.id);
        this.loadProfitability(proj.id);
      },
      error: (error) => alert(error.error?.message || error.message || 'Error al registrar el tiempo')
    });
  }

  // ===== PERMISOS =====

  canPerformAction(action: 'edit' | 'start' | 'complete' | 'cancel' | 'addTask' | 'addTime'): boolean {
    const proj = this.project();
    if (!proj) return false;
    return canPerformAction(proj.status, action);
  }

  // ===== UTILIDADES DE VISTA =====

  getStatusLabel(status: string): string {
    return PROJECT_STATUS_LABELS[status as keyof typeof PROJECT_STATUS_LABELS] || status;
  }

  getStatusColor(status: string): string {
    return PROJECT_STATUS_COLORS[status as keyof typeof PROJECT_STATUS_COLORS] || '#6b7280';
  }

  getBillingTypeLabel(type: string): string {
    return PROJECT_BILLING_TYPE_LABELS[type as keyof typeof PROJECT_BILLING_TYPE_LABELS] || type;
  }

  getTaskStatusLabel(status: string): string {
    return TASK_STATUS_LABELS[status as keyof typeof TASK_STATUS_LABELS] || status;
  }

  getTaskStatusColor(status: string): string {
    return TASK_STATUS_COLORS[status as keyof typeof TASK_STATUS_COLORS] || '#6b7280';
  }

  getTaskPriorityLabel(priority: string): string {
    return TASK_PRIORITY_LABELS[priority as keyof typeof TASK_PRIORITY_LABELS] || priority;
  }

  getTaskPriorityColor(priority: string): string {
    return TASK_PRIORITY_COLORS[priority as keyof typeof TASK_PRIORITY_COLORS] || '#6b7280';
  }

  getTaskProgress() {
    return calculateTaskProgress(this.tasks());
  }

  getProfitabilityColor(isProfitable: boolean): string {
    return getProfitabilityColor(isProfitable);
  }

  formatDate(date: Date | string | null): string {
    if (!date) return '-';
    const d = toLocalDate(date);
    return d.toLocaleDateString('es-CL', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  }

  formatCurrency(amount: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      minimumFractionDigits: 0
    }).format(amount || 0);
  }
}
