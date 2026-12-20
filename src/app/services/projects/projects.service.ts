// projects.service.ts
import { Injectable, Inject, PLATFORM_ID } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { isPlatformBrowser } from '@angular/common';
import { BaseApiService } from '../base-api.service';

import {
  ProjectResponseDto,
  CreateProjectDto,
  UpdateProjectDto,
  CancelProjectDto,
  ProjectSummaryDto,
  ProjectProfitabilityDto,
  TaskResponseDto,
  CreateTaskDto,
  TimeEntryResponseDto,
  CreateTimeEntryDto
} from '../../interfaces/project.interfaces';
import { HeadersService } from '../headers.service';

@Injectable({
  providedIn: 'root'
})
export class ProjectsService extends BaseApiService {
  private tenantId: string | null = null;

  constructor(
    override http: HttpClient,
    override headersService: HeadersService,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    super(http, headersService);
    this.initializeTenantId();
  }

  /**
   * Inicializa el tenant-id desde localStorage (solo en browser)
   */
  private initializeTenantId(): void {
    if (isPlatformBrowser(this.platformId)) {
      this.tenantId = localStorage.getItem('tenant_id');
      if (this.tenantId) {
        this.headersService.setTenantId(this.tenantId);
      }
    }
  }

  /**
   * Asegura que el tenant-id esté configurado antes de cada petición
   */
  private ensureTenantId(): void {
    if (isPlatformBrowser(this.platformId)) {
      const currentTenantId = localStorage.getItem('tenant_id');
      if (currentTenantId && currentTenantId !== this.tenantId) {
        this.tenantId = currentTenantId;
        this.headersService.setTenantId(currentTenantId);
      }
    }
  }

  // ==================== PROJECT CRUD ====================

  /**
   * Crear un nuevo proyecto
   */
  createProject(project: CreateProjectDto): Observable<ProjectResponseDto> {
    this.ensureTenantId();
    return this.postData<ProjectResponseDto>('projects', project);
  }

  /**
   * Editar un proyecto pendiente
   */
  updateProject(id: string, project: UpdateProjectDto): Observable<ProjectResponseDto> {
    this.ensureTenantId();
    return this.putData<ProjectResponseDto>(`projects/${id}`, project);
  }

  /**
   * Obtener todos los proyectos
   */
  getProjects(): Observable<ProjectResponseDto[]> {
    this.ensureTenantId();
    return this.getData<ProjectResponseDto[]>('projects');
  }

  /**
   * Obtener proyectos activos (PENDING o IN_PROGRESS)
   */
  getActiveProjects(): Observable<ProjectResponseDto[]> {
    this.ensureTenantId();
    return this.getData<ProjectResponseDto[]>('projects/active');
  }

  /**
   * Obtener un proyecto por ID (incluye tareas y registros de tiempo)
   */
  getProjectById(id: string): Observable<ProjectResponseDto> {
    this.ensureTenantId();
    return this.getData<ProjectResponseDto>(`projects/${id}`);
  }

  /**
   * Obtener resumen de horas/costo de un proyecto
   */
  getProjectSummary(id: string): Observable<ProjectSummaryDto> {
    this.ensureTenantId();
    return this.getData<ProjectSummaryDto>(`projects/${id}/summary`);
  }

  /**
   * Obtener rentabilidad de un proyecto
   */
  getProjectProfitability(id: string): Observable<ProjectProfitabilityDto> {
    this.ensureTenantId();
    return this.getData<ProjectProfitabilityDto>(`projects/${id}/profitability`);
  }

  // ==================== WORKFLOW OPERATIONS ====================

  /**
   * Iniciar proyecto (PENDING/ON_HOLD -> IN_PROGRESS)
   */
  startProject(id: string): Observable<ProjectResponseDto> {
    this.ensureTenantId();
    return this.putData<ProjectResponseDto>(`projects/${id}/start`, {});
  }

  /**
   * Completar proyecto (IN_PROGRESS -> COMPLETED)
   */
  completeProject(id: string): Observable<ProjectResponseDto> {
    this.ensureTenantId();
    return this.putData<ProjectResponseDto>(`projects/${id}/complete`, {});
  }

  /**
   * Cancelar proyecto
   */
  cancelProject(id: string, dto: CancelProjectDto): Observable<ProjectResponseDto> {
    this.ensureTenantId();
    return this.putData<ProjectResponseDto>(`projects/${id}/cancel`, dto);
  }

  // ==================== TASKS ====================

  /**
   * Crear una tarea dentro de un proyecto
   */
  createTask(projectId: string, task: CreateTaskDto): Observable<TaskResponseDto> {
    this.ensureTenantId();
    return this.postData<TaskResponseDto>(`projects/${projectId}/tasks`, task);
  }

  /**
   * Listar tareas de un proyecto
   */
  getProjectTasks(projectId: string): Observable<TaskResponseDto[]> {
    this.ensureTenantId();
    return this.getData<TaskResponseDto[]>(`projects/${projectId}/tasks`);
  }

  /**
   * Iniciar tarea (TODO -> IN_PROGRESS)
   */
  startTask(taskId: string): Observable<TaskResponseDto> {
    this.ensureTenantId();
    return this.putData<TaskResponseDto>(`projects/tasks/${taskId}/start`, {});
  }

  /**
   * Completar tarea (-> DONE)
   */
  completeTask(taskId: string): Observable<TaskResponseDto> {
    this.ensureTenantId();
    return this.putData<TaskResponseDto>(`projects/tasks/${taskId}/complete`, {});
  }

  // ==================== TIME ENTRIES ====================

  /**
   * Registrar tiempo trabajado
   */
  createTimeEntry(entry: CreateTimeEntryDto): Observable<TimeEntryResponseDto> {
    this.ensureTenantId();
    return this.postData<TimeEntryResponseDto>('projects/time', entry);
  }

  /**
   * Obtener historial de tiempo de un proyecto
   */
  getProjectTimeEntries(projectId: string): Observable<TimeEntryResponseDto[]> {
    this.ensureTenantId();
    return this.getData<TimeEntryResponseDto[]>(`projects/${projectId}/time`);
  }
}
