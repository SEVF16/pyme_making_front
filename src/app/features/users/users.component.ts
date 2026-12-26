import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { Router } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { LucideAngularModule, Plus, RefreshCw, Search, Trash2, TriangleAlert, Users } from 'lucide-angular';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { UsersService } from '../../services/users/users.service';
import { AuthService } from '../../services/auth.service';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { UserFormComponent } from './user-form/user-form.component';
import { DataChangeEvent } from '../../shared/interfaces/data-change-event.interface';
import {
  ICreateUserInvitationDto,
  IUser,
  UserRole,
  UserStatus,
  USER_ROLE_LABELS,
  USER_STATUS_LABELS,
} from '../../interfaces/users/users.interfaces';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { relativeTime, toLocalDate } from '../../shared/utils/date.util';
import { escapeHtml, statusBadgeHtml } from '../../shared/utils/status-badges';

const MANAGE_ROLES = ['admin', 'manager'];

/** Cantidad de usuarios que se traen (la tabla pagina y filtra en el cliente) */
const LIMIT = 100;

const STATUS_BADGE: Record<string, string> = {
  active: 'success',
  pending: 'warning',
  inactive: 'neutral',
  suspended: 'danger',
};

const ROLE_BADGE: Record<string, string> = {
  admin: 'primary',
  manager: 'info',
  employee: 'neutral',
  viewer: 'neutral',
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Fila de la tabla: el usuario más lo que se calcula para mostrarlo */
interface UserRow extends IUser {
  name: string;
  initials: string;
  isSelf: boolean;
}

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
  readonly UsersIcon = Users;
  readonly PlusIcon = Plus;
  readonly RefreshIcon = RefreshCw;
  readonly SearchIcon = Search;
  readonly TrashIcon = Trash2;
  readonly AlertIcon = TriangleAlert;

  readonly users = signal<IUser[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly hasMore = signal(false);

  readonly search = signal('');
  readonly status = signal<UserStatus | ''>('');
  readonly role = signal<UserRole | ''>('');

  readonly statusFilters: { value: UserStatus | ''; label: string }[] = [
    { value: '', label: 'Todos' },
    { value: 'active', label: 'Activos' },
    { value: 'pending', label: 'Pendientes' },
    { value: 'inactive', label: 'Inactivos' },
    { value: 'suspended', label: 'Suspendidos' },
  ];

  readonly roleOptions: { value: UserRole | ''; label: string }[] = [
    { value: '', label: 'Todos los roles' },
    ...(Object.entries(USER_ROLE_LABELS) as [UserRole, string][]).map(([value, label]) => ({ value, label })),
  ];

  /** Solo admin/manager pueden invitar o eliminar usuarios (reflejo del RoleGuard del backend) */
  canManageUsers = false;

  private currentUserId: string | undefined;

  /** Usuarios con los datos listos para mostrar */
  private readonly rows = computed<UserRow[]>(() =>
    this.users().map(user => {
      const name = `${user.firstName} ${user.lastName}`.trim() || user.email;
      return {
        ...user,
        name,
        initials: name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?',
        isSelf: !!user.id && user.id === this.currentUserId,
      };
    })
  );

  readonly statusCounts = computed(() => {
    const counts: Record<string, number> = { '': this.users().length, active: 0, pending: 0, inactive: 0, suspended: 0 };
    this.users().forEach(u => { counts[u.status] = (counts[u.status] || 0) + 1; });
    return counts;
  });

  /** Inactivos y suspendidos solo aparecen si hay alguien en ese estado (o está elegido) */
  readonly visibleStatusFilters = computed(() =>
    this.statusFilters.filter(f =>
      ['', 'active', 'pending'].includes(f.value) || this.statusCounts()[f.value] > 0 || this.status() === f.value
    )
  );

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.status();
    const role = this.role();
    return this.rows().filter(u =>
      (!status || u.status === status) &&
      (!role || u.role === role) &&
      (!term || [u.name, u.email, u.phone].some(v => (v || '').toLowerCase().includes(term)))
    );
  });

  readonly hasFilters = computed(() => !!(this.search().trim() || this.status() || this.role()));

  /** Indicadores sobre todos los usuarios cargados */
  readonly kpis = computed(() => {
    const users = this.users();
    const weekAgo = Date.now() - WEEK_MS;
    return {
      total: users.length,
      active: users.filter(u => u.status === 'active').length,
      pending: users.filter(u => u.status === 'pending').length,
      admins: users.filter(u => u.role === 'admin').length,
      managers: users.filter(u => u.role === 'manager').length,
      recent: users.filter(u => u.lastLoginAt && toLocalDate(u.lastLoginAt).getTime() >= weekAgo).length,
      neverLoggedIn: users.filter(u => !u.lastLoginAt).length,
    };
  });

  // ===== Eliminación =====
  readonly userToDelete = signal<UserRow | null>(null);
  readonly deleting = signal(false);

  // ===== Invitación =====
  readonly formSidebarConfig: SidebarConfig = { visible: false, position: 'right', size: 'full' };
  readonly formValid = signal(false);
  readonly saving = signal(false);
  private pendingDto: ICreateUserInvitationDto | null = null;

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'name',
      header: 'Usuario',
      customRender: (u: UserRow) =>
        `<span class="user-cell">` +
          `<span class="mini-avatar lg" aria-hidden="true">${escapeHtml(u.initials)}</span>` +
          `<span class="user-cell-text">` +
            `<span class="cell-title">${escapeHtml(u.name)}${u.isSelf ? ' <span class="badge info">Tú</span>' : ''}</span>` +
            `<span class="cell-sub d-block">${escapeHtml(u.email)}</span>` +
          `</span>` +
        `</span>`
    },
    {
      field: 'role',
      header: 'Rol',
      width: '150px',
      customRender: (u: UserRow) =>
        `<span class="badge ${ROLE_BADGE[u.role] || 'neutral'}">${escapeHtml(USER_ROLE_LABELS[u.role] || u.role)}</span>`
    },
    {
      field: 'phone',
      header: 'Teléfono',
      width: '150px',
      customRender: (u: UserRow) => escapeHtml(u.phone || '—')
    },
    {
      field: 'lastLoginAt',
      header: 'Último acceso',
      width: '190px',
      customRender: (u: UserRow) => {
        if (u.lastLoginAt) {
          const when = toLocalDate(u.lastLoginAt);
          return `<span>${escapeHtml(relativeTime(u.lastLoginAt))}</span>` +
            `<span class="cell-sub d-block">${escapeHtml(when.toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }))}</span>`;
        }
        return u.status === 'pending'
          ? `<span class="cell-sub">Aún no acepta la invitación</span>`
          : `<span class="cell-sub">Nunca ha ingresado</span>`;
      }
    },
    {
      field: 'status',
      header: 'Estado',
      width: '160px',
      customRender: (u: UserRow) =>
        statusBadgeHtml(USER_STATUS_LABELS[u.status] || u.status, STATUS_BADGE[u.status] || 'neutral') +
        (!u.emailVerified && u.status !== 'pending' ? `<span class="cell-sub d-block">Correo sin verificar</span>` : '')
    },
    {
      field: 'actions',
      header: 'Acciones',
      width: '130px',
      align: 'center',
      actions: [
        {
          label: 'Ver',
          icon: 'eye',
          severity: 'info',
          tooltip: 'Ver ficha',
          command: (rowData) => this.viewUser(rowData)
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
    emptyMessage: 'No hay usuarios con esos filtros',
    tableStyleClass: 'table-hover'
  });

  constructor(
    private usersService: UsersService,
    private authService: AuthService,
    private messageService: MessageService,
    private router: Router,
  ) {}

  ngOnInit(): void {
    const current = this.authService.currentUser;
    this.currentUserId = current?.id;
    this.canManageUsers = !!current?.role && MANAGE_ROLES.includes(current.role);
    this.loadUsers();
  }

  loadUsers(): void {
    this.loading.set(true);
    this.error.set(null);

    this.usersService.getUsersSummary({ limit: LIMIT, offset: 0, sortField: 'createdAt', sortDirection: 'DESC' }).subscribe({
      next: (response) => {
        this.users.set(response.data.result);
        this.hasMore.set(!!response.data.hasNext);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(apiErrorMessage(error, 'No se pudieron cargar los usuarios'));
        this.loading.set(false);
      }
    });
  }

  setStatus(value: UserStatus | ''): void {
    this.status.set(value);
  }

  clearFilters(): void {
    this.search.set('');
    this.status.set('');
    this.role.set('');
  }

  /** Ficha del usuario (la edición se hace desde ahí) */
  viewUser(rowData: any): void {
    if (!rowData?.id) return;
    this.router.navigate(['/users', rowData.id]);
  }

  // ===== Eliminación =====

  confirmDeleteUser(rowData: UserRow): void {
    this.userToDelete.set(rowData);
  }

  cancelDelete(): void {
    if (!this.deleting()) this.userToDelete.set(null);
  }

  deleteUser(): void {
    const user = this.userToDelete();
    if (!user?.id || this.deleting()) return;

    this.deleting.set(true);
    this.usersService.deleteUser(user.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.userToDelete.set(null);
        this.messageService.add({ severity: 'success', summary: 'Éxito', detail: `Se eliminó a ${user.name}` });
        this.loadUsers();
      },
      error: (error) => {
        this.deleting.set(false);
        this.userToDelete.set(null);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: apiErrorMessage(error, 'No se pudo eliminar el usuario')
        });
      }
    });
  }

  // ===== Invitación =====

  openFormSidebar(): void {
    this.pendingDto = null;
    this.formValid.set(false);
    this.formSidebarConfig.visible = true;
  }

  closeFormSidebar(): void {
    this.formSidebarConfig.visible = false;
    this.pendingDto = null;
  }

  onUserChange(event: DataChangeEvent<ICreateUserInvitationDto>): void {
    this.formValid.set(event.isValid);
    this.pendingDto = event.data;
  }

  saveUser(): void {
    if (!this.pendingDto || !this.formValid() || this.saving()) return;

    this.saving.set(true);
    // El listado solo invita: la edición se hace en la ficha (/users/:id)
    this.usersService.inviteUser(this.pendingDto).subscribe({
      next: (response) => {
        this.saving.set(false);
        const result = response.data;
        if (result && result.invitationSent === false) {
          this.messageService.add({
            severity: 'warn',
            summary: 'Usuario creado',
            detail: result.notificationError
              ? `No se pudo enviar el correo de invitación: ${result.notificationError}`
              : 'No se pudo enviar el correo de invitación.'
          });
        } else {
          this.messageService.add({ severity: 'success', summary: 'Éxito', detail: 'Invitación enviada con éxito' });
        }
        this.closeFormSidebar();
        this.loadUsers();
      },
      error: (error) => {
        this.saving.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: apiErrorMessage(error, 'Error al enviar la invitación')
        });
      }
    });
  }
}
