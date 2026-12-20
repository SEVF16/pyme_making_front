import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import {
  ArrowLeft, BadgeCheck, KeyRound, Mail, Pencil, Phone, ShieldCheck, TriangleAlert, LucideAngularModule,
} from 'lucide-angular';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { UserFormComponent } from '../user-form/user-form.component';
import { UsersService } from '../../../services/users/users.service';
import { AuthService } from '../../../services/auth.service';
import {
  ICreateUserInvitationDto, IUser, USER_ROLE_LABELS, USER_STATUS_LABELS,
} from '../../../interfaces/users/users.interfaces';
import { DataChangeEvent } from '../../../shared/interfaces/data-change-event.interface';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { toLocalDate } from '../../../shared/utils/date.util';

/** Roles que pueden editar usuarios (igual que el listado) */
const MANAGE_ROLES = ['admin', 'manager'];

const ROLE_DESCRIPTIONS: Record<string, string> = {
  admin: 'Acceso total: configuración, usuarios y todos los módulos.',
  manager: 'Gestiona operaciones y usuarios; sin cambios de configuración crítica.',
  employee: 'Trabaja en los módulos asignados (ventas, inventario, etc.).',
  viewer: 'Solo lectura: puede consultar, no modificar.',
};

const STATUS_BADGE: Record<string, string> = {
  active: 'success',
  pending: 'warning',
  inactive: 'neutral',
  suspended: 'danger',
};

/**
 * Ficha de usuario: rol, estado, acceso y permisos.
 * La edición se hace en un panel lateral dentro de la ficha.
 */
@Component({
  selector: 'app-user-detail',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, ToastModule, ButtonLibComponent, SidebarViewComponent, UserFormComponent],
  providers: [MessageService],
  templateUrl: './user-detail.component.html',
})
export class UserDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly usersService = inject(UsersService);
  private readonly authService = inject(AuthService);
  private readonly messageService = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  readonly BackIcon = ArrowLeft;
  readonly EditIcon = Pencil;
  readonly MailIcon = Mail;
  readonly PhoneIcon = Phone;
  readonly RoleIcon = ShieldCheck;
  readonly VerifiedIcon = BadgeCheck;
  readonly KeyIcon = KeyRound;
  readonly AlertIcon = TriangleAlert;

  readonly roleLabels = USER_ROLE_LABELS as Record<string, string>;
  readonly statusLabels = USER_STATUS_LABELS as Record<string, string>;
  readonly statusBadge = STATUS_BADGE;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly user = signal<IUser | null>(null);

  readonly canManage = signal(false);
  readonly currentUserId = signal<string | null>(null);
  readonly isSelf = computed(() => !!this.user()?.id && this.user()?.id === this.currentUserId());

  // ===== Edición =====
  readonly editSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };
  readonly editing = signal<IUser | null>(null);
  readonly formValid = signal(false);
  readonly saving = signal(false);
  private pendingDto: ICreateUserInvitationDto | null = null;

  readonly fullName = computed(() => {
    const u = this.user();
    if (!u) return '';
    return u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;
  });
  readonly initials = computed(() => {
    const u = this.user();
    if (!u) return '';
    const letters = `${u.firstName?.[0] || ''}${u.lastName?.[0] || ''}` || u.email?.[0] || '?';
    return letters.toUpperCase();
  });
  readonly roleDescription = computed(() => ROLE_DESCRIPTIONS[this.user()?.role || ''] || '');

  ngOnInit(): void {
    const current = this.authService.currentUser;
    this.canManage.set(!!current?.role && MANAGE_ROLES.includes(current.role));
    this.currentUserId.set(current?.id || null);

    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const id = params.get('id');
      if (id) this.load(id);
    });
  }

  load(id: string = this.user()?.id || this.route.snapshot.paramMap.get('id') || ''): void {
    if (!id) return;
    this.loading.set(true);
    this.error.set(null);
    this.usersService.getUserById(id).subscribe({
      next: response => {
        this.user.set(response.data);
        this.loading.set(false);
      },
      error: err => {
        this.loading.set(false);
        this.user.set(null);
        this.error.set(err?.status === 404 ? 'El usuario no existe o fue eliminado.' : apiErrorMessage(err, 'No se pudo cargar el usuario.'));
      },
    });
  }

  back(): void {
    this.router.navigate(['/users']);
  }

  // ===== Edición =====
  edit(): void {
    const user = this.user();
    if (!user || !this.canManage()) return;
    this.pendingDto = null;
    this.formValid.set(false);
    this.editing.set({ ...user });
    this.editSidebar.visible = true;
  }

  closeEditor(): void {
    this.editSidebar.visible = false;
    this.editing.set(null);
    this.pendingDto = null;
  }

  onUserChange(event: DataChangeEvent<ICreateUserInvitationDto>): void {
    this.pendingDto = event.data;
    this.formValid.set(event.isValid);
  }

  save(): void {
    const id = this.user()?.id;
    if (!id || !this.pendingDto || !this.formValid() || this.saving()) return;
    this.saving.set(true);
    this.usersService.updateUser(id, {
      firstName: this.pendingDto.firstName,
      lastName: this.pendingDto.lastName,
      phone: this.pendingDto.phone,
      role: this.pendingDto.role,
    }).subscribe({
      next: () => {
        this.saving.set(false);
        this.closeEditor();
        this.messageService.add({ severity: 'success', summary: 'Usuario actualizado', detail: 'Los cambios se guardaron.' });
        this.load(id);
      },
      error: err => {
        this.saving.set(false);
        this.messageService.add({ severity: 'error', summary: 'No se pudo guardar', detail: apiErrorMessage(err, 'Error al guardar el usuario') });
      },
    });
  }

  // ===== Formato =====
  formatDate(value: string | Date | null | undefined): string {
    const date = toLocalDate(value as any);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  }

  formatDateTime(value: string | Date | null | undefined): string {
    const date = toLocalDate(value as any);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  }

  /** "hace 3 días" */
  relativeTime(value: string | Date | null | undefined): string {
    const date = toLocalDate(value as any);
    if (isNaN(date.getTime())) return '';
    const diffMs = Date.now() - date.getTime();
    const minutes = Math.round(diffMs / 60000);
    const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
    if (Math.abs(minutes) < 60) return rtf.format(-minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 24) return rtf.format(-hours, 'hour');
    const days = Math.round(hours / 24);
    if (Math.abs(days) < 30) return rtf.format(-days, 'day');
    const months = Math.round(days / 30);
    return rtf.format(-months, 'month');
  }

  permissionLabel(permission: string): string {
    return permission.replace(/[_.:-]+/g, ' ').replace(/^\w/, c => c.toUpperCase());
  }
}
