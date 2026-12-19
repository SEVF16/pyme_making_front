import { CommonModule } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { Building2, LucideAngularModule, Plus } from 'lucide-angular';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { SuppliersService } from '../../services/suppliers/suppliers.service';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { ApiResponse } from '../../interfaces/api-response.interfaces';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { SupplierFormComponent } from './supplier-form/supplier-form.component';
import { DataChangeEvent } from '../../shared/interfaces/data-change-event.interface';
import {
  ICreateSupplierDto,
  ISupplier,
  ISupplierListResult,
  SUPPLIER_BUSINESS_TYPE_LABELS,
  SUPPLIER_STATUS_LABELS,
} from '../../interfaces/suppliers/suppliers.interfaces';

@Component({
  selector: 'app-suppliers',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomDataTableComponent,
    LucideAngularModule, ButtonLibComponent, SidebarViewComponent, SupplierFormComponent, ToastModule],
  templateUrl: './suppliers.component.html',
  styleUrl: './suppliers.component.scss',
  providers: [MessageService]
})
export class SuppliersComponent implements OnInit {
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

  selectedSupplier: ISupplier | null = null;
  private pendingDto: ICreateSupplierDto | null = null;
  supplierToDelete: ISupplier | null = null;

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'name',
      header: 'Proveedor',
      template: 'nameWithSubtitle',
      subtitle: 'rut',
    },
    {
      field: 'email',
      header: 'Correo',
    },
    {
      field: 'phone',
      header: 'Teléfono',
    },
    {
      field: 'businessTypeLabel',
      header: 'Tipo',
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
          command: (rowData) => this.viewSupplier(rowData)
        },
        {
          label: 'Editar',
          icon: 'edit',
          severity: 'primary',
          tooltip: 'Editar proveedor',
          command: (rowData) => this.editSupplier(rowData)
        },
        {
          label: 'Eliminar',
          icon: 'delete',
          severity: 'danger',
          tooltip: 'Eliminar proveedor',
          command: (rowData) => this.confirmDeleteSupplier(rowData)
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
    emptyMessage: 'No hay proveedores registrados',
    tableStyleClass: 'table-hover'
  });

  public data: any = [];
  formSidebarConfig: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  constructor(
    private suppliersService: SuppliersService,
    private messageService: MessageService,
  ) {}

  ngOnInit(): void {
    this.loadSuppliers();
  }

  openFormSidebar(): void {
    this.selectedSupplier = null;
    this.pendingDto = null;
    this.isDisabled = false;
    this.formSidebarConfig.visible = true;
  }

  closeFormSidebar(): void {
    this.formSidebarConfig.visible = false;
    this.selectedSupplier = null;
    this.pendingDto = null;
  }

  loadSuppliers(page: number = 1): void {
    this.loading = true;
    this.error = null;

    const offset = (page - 1) * this.itemsPerPage;

    this.suppliersService.getSuppliers({ limit: this.itemsPerPage, offset }).subscribe({
      next: (response: ApiResponse<ISupplierListResult>) => {
        this.totalItems = response.data.total;
        this.hasNext = offset + this.itemsPerPage < response.data.total;
        this.currentPage = page;
        this.loading = false;
        this.setTable(response.data.data);
      },
      error: (error) => {
        this.error = 'Error al cargar los proveedores';
        this.loading = false;
        console.error('Error loading suppliers:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'No se pudieron cargar los proveedores'
        });
      }
    });
  }

  private setTable(suppliers: ISupplier[]): void {
    this.data = suppliers.map(supplier => ({
      id: supplier.id,
      name: supplier.displayName,
      rut: supplier.rut,
      email: supplier.email,
      phone: supplier.phone,
      businessType: supplier.businessType,
      businessTypeLabel: SUPPLIER_BUSINESS_TYPE_LABELS[supplier.businessType] || supplier.businessType,
      status: supplier.status,
      statusLabel: SUPPLIER_STATUS_LABELS[supplier.status] || supplier.status,
    }));
  }

  onSupplierChange(event: DataChangeEvent<ICreateSupplierDto>): void {
    this.isDisabled = event.isValid;
    this.pendingDto = event.data;
  }

  viewSupplier(rowData: any): void {
    if (!rowData?.id) return;
    this.loading = true;
    this.suppliersService.getSupplierById(rowData.id).subscribe({
      next: (response: ApiResponse<ISupplier>) => {
        this.loading = false;
        this.selectedSupplier = response.data;
        this.pendingDto = null;
        this.formSidebarConfig.visible = true;
      },
      error: (error) => {
        this.loading = false;
        console.error('Error loading supplier:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'No se pudo cargar el proveedor'
        });
      }
    });
  }

  editSupplier(rowData: any): void {
    this.viewSupplier(rowData);
  }

  confirmDeleteSupplier(rowData: any): void {
    this.supplierToDelete = { id: rowData.id, displayName: rowData.name } as ISupplier;
  }

  cancelDelete(): void {
    this.supplierToDelete = null;
  }

  deleteSupplier(): void {
    if (!this.supplierToDelete?.id || this.deleting) return;

    this.deleting = true;
    const id = this.supplierToDelete.id;

    this.suppliersService.deleteSupplier(id).subscribe({
      next: () => {
        this.deleting = false;
        this.supplierToDelete = null;
        this.messageService.add({
          severity: 'success',
          summary: 'Éxito',
          detail: 'Proveedor eliminado con éxito'
        });
        this.loadSuppliers(this.currentPage);
      },
      error: (error) => {
        this.deleting = false;
        console.error('Error deleting supplier:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: error?.error?.message || 'No se pudo eliminar el proveedor'
        });
      }
    });
  }

  saveSupplier(): void {
    if (!this.pendingDto || !this.isDisabled || this.saving) return;

    this.saving = true;

    const onSuccess = (message: string) => {
      this.saving = false;
      this.messageService.add({ severity: 'success', summary: 'Éxito', detail: message });
      this.closeFormSidebar();
      this.loadSuppliers(this.currentPage);
    };

    const onError = (error: any) => {
      this.saving = false;
      console.error('Error guardando proveedor:', error);
      this.messageService.add({
        severity: 'error',
        summary: 'Error',
        detail: error?.error?.message || 'Error al guardar el proveedor'
      });
    };

    if (this.selectedSupplier?.id) {
      const { rut, companyId, ...updateDto } = this.pendingDto;
      this.suppliersService.updateSupplier(this.selectedSupplier.id, updateDto).subscribe({
        next: () => onSuccess('Proveedor actualizado con éxito'),
        error: onError,
      });
    } else {
      this.suppliersService.createSupplier(this.pendingDto).subscribe({
        next: () => onSuccess('Proveedor creado con éxito'),
        error: onError,
      });
    }
  }
}
