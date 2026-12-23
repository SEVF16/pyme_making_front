// project.interfaces.ts
// Interfaces y tipos para el módulo de Proyectos (Projects)

export type ProjectStatus =
  | 'pending'
  | 'in_progress'
  | 'on_hold'
  | 'completed'
  | 'billed'
  | 'cancelled';

export type ProjectBillingType =
  | 'fixed_price'
  | 'time_and_materials'
  | 'retainer';

export type TaskStatus =
  | 'todo'
  | 'in_progress'
  | 'done'
  | 'blocked';

export type TaskPriority =
  | 'low'
  | 'medium'
  | 'high'
  | 'urgent';

// ==================== RESPONSE DTOs ====================

export interface ProjectProductSnapshot {
  id: string;
  name: string;
  sku?: string;
  productType?: string;
}

export interface TaskResponseDto {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assignedToUserId: string | null;
  estimatedHours: number | null;
  actualHours: number;
  dueDate: Date | string | null;
  completedDate: Date | string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface TimeEntryResponseDto {
  id: string;
  projectId: string;
  taskId: string | null;
  userId: string;
  hours: number;
  workDate: Date | string;
  description: string | null;
  hourlyRate: number | null;
  totalCost: number | null;
  isBillable: boolean;
  createdAt: Date | string;
}

export interface ProjectResponseDto {
  id: string;
  companyId: string;
  customerId: string;
  productId: string;
  product?: ProjectProductSnapshot | null;
  name: string;
  description: string | null;
  status: ProjectStatus;
  billingType: ProjectBillingType;
  soldPrice: number;
  estimatedHours: number | null;
  actualHours: number;
  actualCost: number;
  startDate: Date | string | null;
  dueDate: Date | string | null;
  completedDate: Date | string | null;
  contactPerson: string | null;
  contactEmail: string | null;
  invoiceId: string | null;
  metadata?: Record<string, any> | null;
  tasks?: TaskResponseDto[];
  timeEntries?: TimeEntryResponseDto[];
  createdAt: Date | string;
  updatedAt: Date | string;
}

// ==================== SUMMARY / PROFITABILITY DTOs ====================

export interface ProjectHoursByTaskDto {
  task: string;
  hours: number;
}

export interface ProjectSummaryDto {
  project: ProjectResponseDto;
  totalHours: number;
  totalCost: number;
  profitMargin: number;
  profitMarginPercentage: number;
  hoursByTask: ProjectHoursByTaskDto[];
}

export interface ProjectProfitabilityDto {
  soldPrice: number;
  actualCost: number;
  actualHours: number;
  profitMargin: number;
  profitMarginPercentage: number;
  isProfitable: boolean;
}

// ==================== CREATE / UPDATE DTOs ====================

export interface CreateProjectDto {
  name: string;
  description?: string;
  customerId: string;
  productId: string;
  billingType?: ProjectBillingType;
  soldPrice: number;
  estimatedHours?: number;
  startDate?: string;
  dueDate?: string;
  contactPerson?: string;
  contactEmail?: string;
}

export type UpdateProjectDto = Partial<CreateProjectDto>;

export interface CancelProjectDto {
  reason?: string;
}

export interface CreateTaskDto {
  name: string;
  description?: string;
  assignedToUserId?: string;
  estimatedHours?: number;
  priority?: TaskPriority;
  dueDate?: string;
}

export interface CreateTimeEntryDto {
  projectId: string;
  taskId?: string;
  hours: number;
  workDate: string;
  description?: string;
  hourlyRate?: number;
  isBillable?: boolean;
}

// ==================== API RESPONSE WRAPPERS ====================

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  error?: string;
}

// ==================== CONSTANTES ====================

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  'pending': 'Pendiente',
  'in_progress': 'En Progreso',
  'on_hold': 'En Pausa',
  'completed': 'Completado',
  'billed': 'Facturado',
  'cancelled': 'Cancelado'
};

export const PROJECT_STATUS_COLORS: Record<ProjectStatus, string> = {
  'pending': '#6b7280',
  'in_progress': '#3b82f6',
  'on_hold': '#f59e0b',
  'completed': '#10b981',
  'billed': '#8b5cf6',
  'cancelled': '#ef4444'
};

export const PROJECT_BILLING_TYPE_LABELS: Record<ProjectBillingType, string> = {
  'fixed_price': 'Precio Fijo',
  'time_and_materials': 'Tiempo y Materiales',
  'retainer': 'Retainer'
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  'todo': 'Pendiente',
  'in_progress': 'En Progreso',
  'done': 'Completada',
  'blocked': 'Bloqueada'
};

export const TASK_STATUS_COLORS: Record<TaskStatus, string> = {
  'todo': '#6b7280',
  'in_progress': '#3b82f6',
  'done': '#10b981',
  'blocked': '#ef4444'
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  'low': 'Baja',
  'medium': 'Media',
  'high': 'Alta',
  'urgent': 'Urgente'
};

export const TASK_PRIORITY_COLORS: Record<TaskPriority, string> = {
  'low': '#6b7280',
  'medium': '#3b82f6',
  'high': '#f59e0b',
  'urgent': '#ef4444'
};

// ==================== UTILIDADES ====================

/**
 * Verifica si una acción está permitida según el estado del proyecto
 */
export function canPerformAction(
  status: ProjectStatus,
  action: 'edit' | 'start' | 'complete' | 'cancel' | 'addTask' | 'addTime'
): boolean {
  const permissions: Record<ProjectStatus, string[]> = {
    'pending': ['edit', 'start', 'cancel', 'addTask', 'addTime'],
    'in_progress': ['complete', 'cancel', 'addTask', 'addTime'],
    'on_hold': ['start', 'cancel', 'addTask', 'addTime'],
    'completed': [],
    'billed': [],
    'cancelled': []
  };

  return permissions[status]?.includes(action) || false;
}

/**
 * Verifica si una acción está permitida según el estado de la tarea
 */
export function canPerformTaskAction(
  status: TaskStatus,
  action: 'start' | 'complete'
): boolean {
  const permissions: Record<TaskStatus, string[]> = {
    'todo': ['start'],
    'in_progress': ['complete'],
    'done': [],
    'blocked': []
  };

  return permissions[status]?.includes(action) || false;
}

/**
 * Calcula el porcentaje de progreso del proyecto en base a las horas
 */
export function calculateProgressPercentage(actualHours: number, estimatedHours: number | null): number {
  if (!estimatedHours || estimatedHours <= 0) return 0;
  const percentage = (actualHours / estimatedHours) * 100;
  return Math.min(Math.round(percentage), 100);
}

/**
 * Calcula el progreso de tareas completadas de un proyecto
 */
export function calculateTaskProgress(tasks: TaskResponseDto[] | undefined): { done: number; total: number; percentage: number } {
  if (!tasks || tasks.length === 0) {
    return { done: 0, total: 0, percentage: 0 };
  }
  const done = tasks.filter(t => t.status === 'done').length;
  const total = tasks.length;
  const percentage = Math.round((done / total) * 100);
  return { done, total, percentage };
}

/**
 * Obtiene el color asociado a la rentabilidad
 */
export function getProfitabilityColor(isProfitable: boolean): string {
  return isProfitable ? '#10b981' : '#ef4444';
}
