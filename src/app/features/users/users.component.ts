import { CommonModule } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { Building2, LucideAngularModule, Plus } from 'lucide-angular';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { UsersService } from '../../services/users/users.service';
import { AuthService } from '../../services/auth.service';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { IUserQuery } from '../../interfaces/users/users-query-params.interfaces';
import { ApiPaginatedResponse, ApiResponse } from '../../interfaces/api-response.interfaces';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { UserFormComponent } from './user-form/user-form.component';
import { DataChangeEvent } from '../../shared/interfaces/data-change-event.interface';
import { ICreateUserInvitationDto, IUser, USER_ROLE_LABELS, USER_STATUS_LABELS } from '../../interfaces/users/users.interfaces';

const MANAGE_ROLES = ['admin', 'manager'];

@Component({
  selector: 'app-users',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomDataTableComponent,
    LucideAngularModule, ButtonLibComponent, SidebarViewComponent, UserFormComponent, ToastModule],
  templateUrl: './users.component.html',
  styleUrl: './users.component.scss',
  providers: [MessageService]
})
export class UsersComponent implements OnInit {
  readonly Building2Icon = Building2;
  readonly PlusIcon = Plus;

  loading = false;
  error: string | null = null;
  currentPage = 1;
  itemsPerPage = 10;
  totalItems = 0;
  hasNext = false;
  isDisabled = false;
  saving = false;
  deleting = false;

  selectedUser: IUser | null = null;
  private pendingDto: ICreateUserInvitationDto | null = null;
  userToDelete: IUser | null = null;

  /** Solo admin/manager pueden crear, editar o eliminar usuarios (reflejo del RoleGuard del backend) */
  canManageUsers = false;

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'name',
      header: 'Usuario',
      template: 'nameWithSubtitle',
      subtitle: 'email',
    },
    {
      field: 'roleLabel',
      header: 'Rol',
    },
    {
      field: 'phone',
      header: 'Teléfono',
    },
    {
      field: 'statusLabel',
      header: 'Estatus',
    },
    {
      field: 'actions',
      header: 'Acciones',
      width: '150px',
      align: 'center',
      actions: [
        {
          label: 'Ver',
          icon: 'eye',
          severity: 'info',
          tooltip: 'Ver detalles',
          command: (rowData) => this.viewUser(rowData)
        },
        {
          label: 'Editar',
          icon: 'edit',
          severity: 'primary',
          tooltip: 'Editar usuario',
          command: (rowData) => this.editUser(rowData),
          visible: () => this.canManageUsers
        },
        {
          label: 'Eliminar',
          icon: 'delete',
          severity: 'danger',
          tooltip: 'Eliminar usuario',
          command: (rowData) => this.confirmDeleteUser(rowData),
          visible: (rowData) => this.canManageUsers && !rowData.isSelf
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
    emptyMessage: 'No hay usuarios registrados',
    tableStyleClass: 'table-hover'
  });

  public data: any = [];
  formSidebarConfig: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  constructor(
    private usersService: UsersService,
    private authService: AuthService,
    private messageService: MessageService,
  ) {}

  ngOnInit(): void {
    const role = this.authService.currentUser?.role;
    this.canManageUsers = !!role && MANAGE_ROLES.includes(role);
    this.loadUsers();
  }

  openFormSidebar(): void {
    this.selectedUser = null;
    this.pendingDto = null;
    this.isDisabled = false;
    this.formSidebarConfig.visible = true;
  }

  closeFormSidebar(): void {
    this.formSidebarConfig.visible = false;
    this.selectedUser = null;
    this.pendingDto = null;
  }

  loadUsers(page: number = 1): void {
    this.loading = true;
    this.error = null;

    const offset = (page - 1) * this.itemsPerPage;

    const queryParams: IUserQuery = {
      limit: this.itemsPerPage,
      offset: offset,
      sortField: 'createdAt',
      sortDirection: 'DESC',
    };

    this.usersService.getUsersSummary(queryParams).subscribe({
      next: (response: ApiPaginatedResponse<IUser>) => {
        this.hasNext = response.data.hasNext;
        this.currentPage = page;
        this.loading = false;
        this.setTable(response.data.result);
      },
      error: (error) => {
        this.error = 'Error al cargar los usuarios';
        this.loading = false;
        console.error('Error loading users:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'No se pudieron cargar los usuarios'
        });
      }
    });
  }

  private setTable(users: IUser[]): void {
    const currentUserId = this.authService.currentUser?.id;

    this.data = users.map(user => ({
      id: user.id,
      name: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      phone: user.phone || '-',
      role: user.role,
      roleLabel: USER_ROLE_LABELS[user.role] || user.role,
      status: user.status,
      statusLabel: USER_STATUS_LABELS[user.status] || user.status,
      isSelf: user.id === currentUserId,
    }));
  }

  onUserChange(event: DataChangeEvent<ICreateUserInvitationDto>): void {
    this.isDisabled = event.isValid;
    this.pendingDto = event.data;
  }

  viewUser(rowData: any): void {
    if (!rowData?.id) return;
    this.loading = true;
    this.usersService.getUserById(rowData.id).subscribe({
      next: (response: ApiResponse<IUser>) => {
        this.loading = false;
        this.selectedUser = response.data;
        this.pendingDto = null;
        this.formSidebarConfig.visible = true;
      },
      error: (error) => {
        this.loading = false;
        console.error('Error loading user:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'No se pudo cargar el usuario'
        });
      }
    });
  }

  editUser(rowData: any): void {
    this.viewUser(rowData);
  }

  confirmDeleteUser(rowData: any): void {
    this.userToDelete = { id: rowData.id, firstName: rowData.name, email: rowData.email } as IUser;
  }

  cancelDelete(): void {
    this.userToDelete = null;
  }

  deleteUser(): void {
    if (!this.userToDelete?.id || this.deleting) return;

    this.deleting = true;
    const id = this.userToDelete.id;

    this.usersService.deleteUser(id).subscribe({
      next: () => {
        this.deleting = false;
        this.userToDelete = null;
        this.messageService.add({
          severity: 'success',
          summary: 'Éxito',
          detail: 'Usuario eliminado con éxito'
        });
        this.loadUsers(this.currentPage);
      },
      error: (error) => {
        this.deleting = false;
        console.error('Error deleting user:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: error?.error?.message || 'No se pudo eliminar el usuario'
        });
      }
    });
  }

  saveUser(): void {
    if (!this.pendingDto || !this.isDisabled || this.saving) return;

    this.saving = true;

    const onSuccess = (message: string) => {
      this.saving = false;
      this.messageService.add({ severity: 'success', summary: 'Éxito', detail: message });
      this.closeFormSidebar();
      this.loadUsers(this.currentPage);
    };

    const onError = (error: any) => {
      this.saving = false;
      console.error('Error guardando usuario:', error);
      this.messageService.add({
        severity: 'error',
        summary: 'Error',
        detail: error?.error?.message || 'Error al guardar el usuario'
      });
    };

    if (this.selectedUser?.id) {
      this.usersService.updateUser(this.selectedUser.id, {
        firstName: this.pendingDto.firstName,
        lastName: this.pendingDto.lastName,
        phone: this.pendingDto.phone,
        role: this.pendingDto.role,
      }).subscribe({
        next: () => onSuccess('Usuario actualizado con éxito'),
        error: onError,
      });
    } else {
      this.usersService.inviteUser(this.pendingDto).subscribe({
        next: () => onSuccess('Invitación enviada con éxito'),
        error: onError,
      });
    }
  }
}
