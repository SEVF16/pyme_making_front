// projects.component.ts
import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { ProjectsService } from '../../services/projects/projects.service';
import {
  ProjectResponseDto,
  PROJECT_STATUS_LABELS,
  PROJECT_STATUS_COLORS,
  PROJECT_BILLING_TYPE_LABELS,
  canPerformAction
} from '../../interfaces/project.interfaces';

import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { ButtonConfig } from '../../shared/components/buttonlib/interfaces/button.interface';
import { Plus, Eye, Edit, PlayCircle, CheckCircle, XCircle, Briefcase, LucideAngularModule } from 'lucide-angular';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { TableColumn } from '../../shared/components/data-table/models/data-table.models';
import { toLocalDate } from '../../shared/utils/date.util';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { ProjectFormComponent } from './project-form/project-form.component';

@Component({
  selector: 'app-projects',
  standalone: true,
  imports: [
    SidebarViewComponent,
    ProjectFormComponent,
    CommonModule,
    CustomDataTableComponent,
    ButtonLibComponent,
    LucideAngularModule
  ],
  templateUrl: './projects.component.html',
  styleUrl: './projects.component.scss'
})
export class ProjectsComponent implements OnInit {
  readonly PlusIcon = Plus;
  readonly EyeIcon = Eye;
  readonly EditIcon = Edit;
  readonly PlayCircleIcon = PlayCircle;
  readonly CheckCircleIcon = CheckCircle;
  readonly XCircleIcon = XCircle;
  readonly BriefcaseIcon = Briefcase;

  projects = signal<ProjectResponseDto[]>([]);
  loading = signal<boolean>(false);
  error = signal<string | null>(null);
  showOnlyActive = signal<boolean>(false);

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'name',
      header: 'Proyecto',
      width: '220px',
    },
    {
      field: 'status',
      header: 'Estado',
      width: '150px',
      customRender: (rowData: ProjectResponseDto) => {
        const label = PROJECT_STATUS_LABELS[rowData.status];
        const color = PROJECT_STATUS_COLORS[rowData.status];
        return `
          <span style="
            background-color: ${color};
            color: white;
            padding: 0.25rem 0.75rem;
            border-radius: 0.375rem;
            font-size: 0.75rem;
            font-weight: 600;
            text-transform: uppercase;
            display: inline-block;
          ">${label}</span>
        `;
      }
    },
    {
      field: 'billingType',
      header: 'Facturación',
      width: '160px',
      customRender: (rowData: ProjectResponseDto) => {
        return PROJECT_BILLING_TYPE_LABELS[rowData.billingType] || rowData.billingType;
      }
    },
    {
      field: 'soldPrice',
      header: 'Precio Vendido',
      width: '150px',
      customRender: (rowData: ProjectResponseDto) => {
        return this.formatCurrency(rowData.soldPrice);
      }
    },
    {
      field: 'estimatedHours',
      header: 'Horas Est.',
      width: '110px',
      customRender: (rowData: ProjectResponseDto) => {
        return rowData.estimatedHours != null ? `${rowData.estimatedHours} h` : '-';
      }
    },
    {
      field: 'actualHours',
      header: 'Horas Reales',
      width: '110px',
      customRender: (rowData: ProjectResponseDto) => {
        return `${rowData.actualHours ?? 0} h`;
      }
    },
    {
      field: 'dueDate',
      header: 'Fecha Límite',
      width: '130px',
      customRender: (rowData: ProjectResponseDto) => {
        return this.formatDate(rowData.dueDate);
      }
    },
    {
      field: 'actions',
      header: 'Acciones',
      width: '220px',
      actions: [
        {
          label: 'Ver',
          icon: 'eye',
          command: (rowData: ProjectResponseDto) => this.viewProject(rowData)
        },
        {
          label: 'Iniciar',
          icon: 'play-circle',
          command: (rowData: ProjectResponseDto) => this.startProject(rowData),
          disabled: (rowData: ProjectResponseDto) => !canPerformAction(rowData.status, 'start')
        },
        {
          label: 'Completar',
          icon: 'check-circle',
          command: (rowData: ProjectResponseDto) => this.completeProject(rowData),
          disabled: (rowData: ProjectResponseDto) => !canPerformAction(rowData.status, 'complete')
        },
        {
          label: 'Cancelar',
          icon: 'x-circle',
          command: (rowData: ProjectResponseDto) => this.cancelProject(rowData),
          disabled: (rowData: ProjectResponseDto) => !canPerformAction(rowData.status, 'cancel')
        }
      ]
    }
  ]);

  newProjectButtonConfig: ButtonConfig = {
    variant: 'primary',
    size: 'md',
    icon: this.PlusIcon,
    text: 'Nuevo Proyecto',
    iconPosition: 'left'
  };

  activeFilterButtonConfig: ButtonConfig = {
    variant: 'outline',
    size: 'md',
    text: 'Solo Activos',
    iconPosition: 'left'
  };

  constructor(
    private projectsService: ProjectsService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    // Accesos directos: ?new=1 abre el formulario de creación
    if (this.route.snapshot.queryParamMap.get('new') === '1') {
      setTimeout(() => this.createNewProject());
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }

    this.loadProjects();
  }

  loadProjects(): void {
    this.loading.set(true);
    this.error.set(null);

    const request$ = this.showOnlyActive()
      ? this.projectsService.getActiveProjects()
      : this.projectsService.getProjects();

    request$.subscribe({
      next: (response) => {
        this.projects.set(response);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set('Error al cargar los proyectos');
        this.loading.set(false);
      }
    });
  }

  toggleActiveFilter(): void {
    this.showOnlyActive.update(v => !v);
    this.loadProjects();
  }

  viewProject(project: ProjectResponseDto): void {
    this.router.navigate(['/projects', project.id]);
  }

  startProject(project: ProjectResponseDto): void {
    if (!confirm(`¿Está seguro de iniciar el proyecto "${project.name}"?`)) {
      return;
    }

    this.projectsService.startProject(project.id).subscribe({
      next: () => {
        this.loadProjects();
      },
      error: (error) => {
        alert(error.error?.message || error.message || 'Error al iniciar el proyecto');
      }
    });
  }

  completeProject(project: ProjectResponseDto): void {
    if (!confirm(`¿Está seguro de marcar como completado el proyecto "${project.name}"?`)) {
      return;
    }

    this.projectsService.completeProject(project.id).subscribe({
      next: () => {
        this.loadProjects();
      },
      error: (error) => {
        alert(error.error?.message || error.message || 'Error al completar el proyecto');
      }
    });
  }

  cancelProject(project: ProjectResponseDto): void {
    const reason = prompt('Razón de la cancelación (opcional):');
    if (reason === null) return; // Usuario canceló el prompt

    this.projectsService.cancelProject(project.id, { reason: reason || undefined }).subscribe({
      next: () => {
        this.loadProjects();
      },
      error: (error) => {
        alert(error.error?.message || error.message || 'Error al cancelar el proyecto');
      }
    });
  }

  /** Panel lateral de creación */
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };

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

  // ===== UTILIDADES =====

  formatDate(date: Date | string | null): string {
    if (!date) return '-';
    const d = toLocalDate(date);
    return d.toLocaleDateString('es-CL', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  formatCurrency(amount: number): string {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      minimumFractionDigits: 0
    }).format(amount);
  }
}
