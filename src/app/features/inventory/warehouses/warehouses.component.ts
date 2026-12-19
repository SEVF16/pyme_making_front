import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import {
  ArrowRight, Boxes, CircleCheck, LucideAngularModule, MapPin, Pencil, Plus, Power, PowerOff, RefreshCw,
  Search, Star, Trash2, TriangleAlert, Warehouse as WarehouseIcon
} from 'lucide-angular';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { WarehouseFormChange, WarehouseFormComponent } from './warehouse-form/warehouse-form.component';
import { WarehousesService } from '../../../services/inventory/warehouses.service';
import {
  CreateWarehouseDto, UpdateWarehouseDto, Warehouse, WAREHOUSE_STATUS_LABELS, WarehouseStatus
} from '../../../interfaces/inventory.interfaces';

type StatusFilter = 'all' | 'active' | 'inactive';
type ConfirmAction = { type: 'deactivate' | 'delete'; warehouse: Warehouse };

@Component({
  selector: 'app-warehouses',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, ToastModule, TooltipModule, LucideAngularModule,
    ButtonLibComponent, SidebarViewComponent, WarehouseFormComponent,
  ],
  templateUrl: './warehouses.component.html',
  providers: [MessageService],
})
export class WarehousesComponent implements OnInit {
  readonly WarehouseIcon = WarehouseIcon;
  readonly PlusIcon = Plus;
  readonly SearchIcon = Search;
  readonly MapPinIcon = MapPin;
  readonly StarIcon = Star;
  readonly EditIcon = Pencil;
  readonly PowerIcon = Power;
  readonly PowerOffIcon = PowerOff;
  readonly TrashIcon = Trash2;
  readonly ArrowIcon = ArrowRight;
  readonly RefreshIcon = RefreshCw;
  readonly BoxesIcon = Boxes;
  readonly CheckIcon = CircleCheck;
  readonly AlertIcon = TriangleAlert;

  readonly statusLabels = WAREHOUSE_STATUS_LABELS;

  readonly warehouses = signal<Warehouse[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly statusFilter = signal<StatusFilter>('all');
  readonly busyId = signal<string | null>(null);

  readonly stats = computed(() => {
    const list = this.warehouses();
    const active = list.filter(w => w.status === WarehouseStatus.ACTIVE).length;
    return {
      total: list.length,
      active,
      inactive: list.length - active,
      defaultName: list.find(w => w.isDefault)?.name ?? 'Sin definir',
    };
  });

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.statusFilter();

    return this.warehouses().filter(w => {
      if (status === 'active' && w.status !== WarehouseStatus.ACTIVE) return false;
      if (status === 'inactive' && w.status === WarehouseStatus.ACTIVE) return false;
      if (!term) return true;
      return [w.name, w.code, w.location, w.address, w.description]
        .some(v => (v || '').toLowerCase().includes(term));
    });
  });

  // Formulario
  formSidebar: SidebarConfig = { visible: false, position: 'right', size: 'medium' };
  editing: Warehouse | null = null;
  formState: WarehouseFormChange | null = null;
  saving = false;

  // Confirmaciones
  confirm: ConfirmAction | null = null;

  constructor(
    private warehousesService: WarehousesService,
    private messageService: MessageService,
    private router: Router,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);

    this.warehousesService.getAll()
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: list => this.warehouses.set(list),
        error: err => this.error.set(this.message(err, 'No se pudieron cargar las bodegas')),
      });
  }

  // ==================== NAVEGACIÓN ====================

  open(w: Warehouse): void {
    this.router.navigate(['/inventory/warehouses', w.id]);
  }

  // ==================== CREAR / EDITAR ====================

  openCreate(): void {
    this.editing = null;
    this.formState = null;
    this.formSidebar.visible = true;
  }

  openEdit(w: Warehouse, event?: Event): void {
    event?.stopPropagation();
    this.editing = w;
    this.formState = null;
    this.formSidebar.visible = true;
  }

  closeForm(): void {
    this.formSidebar.visible = false;
    this.editing = null;
  }

  onFormChange(state: WarehouseFormChange): void {
    this.formState = state;
  }

  save(): void {
    if (!this.formState?.valid || this.saving) return;

    const value = this.formState.value;
    this.saving = true;

    const request$ = this.editing
      ? this.warehousesService.update(this.editing.id, this.toUpdateDto(value))
      : this.warehousesService.create(value);

    request$.pipe(finalize(() => (this.saving = false))).subscribe({
      next: saved => {
        this.toast('success', this.editing ? 'Bodega actualizada' : 'Bodega creada', `${saved?.name ?? value.name} se guardó correctamente.`);
        this.closeForm();
        this.load();
      },
      error: err => this.toast('error', 'No se pudo guardar', this.message(err, 'Revisa los datos e intenta nuevamente.')),
    });
  }

  private toUpdateDto(value: CreateWarehouseDto): UpdateWarehouseDto {
    // UpdateWarehouseDto no acepta code ni isDefault (el backend rechaza campos extra)
    const { code, isDefault, ...rest } = value;
    return rest;
  }

  // ==================== ACCIONES ====================

  setDefault(w: Warehouse, event?: Event): void {
    event?.stopPropagation();
    if (w.isDefault || this.busyId()) return;

    this.busyId.set(w.id);
    this.warehousesService.setDefault(w.id)
      .pipe(finalize(() => this.busyId.set(null)))
      .subscribe({
        next: () => {
          this.toast('success', 'Bodega por defecto', `${w.name} ahora es la bodega por defecto.`);
          this.load();
        },
        error: err => this.toast('error', 'No se pudo actualizar', this.message(err)),
      });
  }

  toggleActive(w: Warehouse, event?: Event): void {
    event?.stopPropagation();
    if (w.status === WarehouseStatus.ACTIVE) {
      this.confirm = { type: 'deactivate', warehouse: w };
      return;
    }

    this.busyId.set(w.id);
    this.warehousesService.activate(w.id)
      .pipe(finalize(() => this.busyId.set(null)))
      .subscribe({
        next: () => {
          this.toast('success', 'Bodega activada', `${w.name} vuelve a estar disponible.`);
          this.load();
        },
        error: err => this.toast('error', 'No se pudo activar', this.message(err)),
      });
  }

  askDelete(w: Warehouse, event?: Event): void {
    event?.stopPropagation();
    this.confirm = { type: 'delete', warehouse: w };
  }

  cancelConfirm(): void {
    if (!this.busyId()) this.confirm = null;
  }

  runConfirm(): void {
    const action = this.confirm;
    if (!action) return;

    const { warehouse } = action;
    this.busyId.set(warehouse.id);

    const request$: Observable<unknown> = action.type === 'delete'
      ? this.warehousesService.remove(warehouse.id)
      : this.warehousesService.deactivate(warehouse.id);

    request$.pipe(finalize(() => this.busyId.set(null))).subscribe({
      next: () => {
        this.toast(
          'success',
          action.type === 'delete' ? 'Bodega eliminada' : 'Bodega desactivada',
          action.type === 'delete'
            ? `${warehouse.name} fue eliminada. Su historial de movimientos se conserva.`
            : `${warehouse.name} ya no recibirá ni despachará stock.`
        );
        this.confirm = null;
        this.load();
      },
      error: err => {
        this.confirm = null;
        this.toast('error', 'Operación no permitida', this.message(err));
      },
    });
  }

  // ==================== HELPERS ====================

  isActive(w: Warehouse): boolean {
    return w.status === WarehouseStatus.ACTIVE;
  }

  private toast(severity: 'success' | 'error' | 'info', summary: string, detail: string): void {
    this.messageService.add({ severity, summary, detail, life: severity === 'error' ? 6000 : 3500 });
  }

  private message(err: any, fallback = 'Ocurrió un error inesperado'): string {
    if (err?.status === 0) return 'No se pudo conectar con el servidor.';
    const m = err?.error?.message;
    if (Array.isArray(m)) return m.join('. ');
    return (typeof m === 'string' && m) || fallback;
  }
}
