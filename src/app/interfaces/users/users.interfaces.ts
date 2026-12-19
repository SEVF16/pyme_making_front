export type UserRole = 'admin' | 'manager' | 'employee' | 'viewer';
export type UserStatus = 'active' | 'inactive' | 'suspended' | 'pending';

/**
 * Interface para el modelo de Usuario (Response del backend)
 */
export interface IUser {
  id?: string;
  companyId: string;
  firstName: string;
  lastName: string;
  fullName?: string;
  email: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  permissions: string[];
  emailVerified: boolean;
  lastLoginAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

/**
 * DTO para invitar (crear) un nuevo usuario
 */
export interface ICreateUserInvitationDto {
  companyId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  role: UserRole;
  permissions?: string[];
}

/**
 * DTO para actualizar un usuario existente
 */
export interface IUpdateUserDto {
  firstName?: string;
  lastName?: string;
  phone?: string;
  role?: UserRole;
  status?: UserStatus;
  emailVerified?: boolean;
  permissions?: string[];
  preferences?: Record<string, any>;
}

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrador',
  manager: 'Gerente',
  employee: 'Empleado',
  viewer: 'Visualizador',
};

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  active: 'Activo',
  inactive: 'Inactivo',
  suspended: 'Suspendido',
  pending: 'Pendiente',
};
