// products.component.ts
import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { ProductsService } from '../../services/products/products.service';
import { Product, ProductChangeEvent, ProductQueryParams } from '../../interfaces/product.interfaces';
import { ApiPaginatedResponse, ApiResponse } from '../../interfaces/api-response.interfaces';
import { TableColumn, TableConfig } from '../../shared/components/data-table/models/data-table.models';
import { CustomDataTableComponent } from '../../shared/components/data-table/custom-data-table.component';
import { Building2, LucideAngularModule, Plus } from 'lucide-angular';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { SidebarViewComponent } from '../../shared/components/sidebar-view/sidebar-view.component';
import { ProductFormComponent } from './product-form/product-form.component';
import { SidebarConfig } from '../../shared/components/sidebar-view/interfaces/siderbar-config.interface';

@Component({
  selector: 'app-products',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomDataTableComponent,
     LucideAngularModule, ButtonLibComponent, SidebarViewComponent, ProductFormComponent, ToastModule],
  templateUrl: './products.component.html',
  styleUrl: './products.component.scss',
  providers: [MessageService]
})
export class ProductsComponent implements OnInit {
  readonly Building2Icon = Building2;
  readonly PlusIcon = Plus;
  products: Product[] = [];
  loading = false;
  error: string | null = null;
  currentPage = 1;
  itemsPerPage = 10;
  totalItems = 0;
  hasNext = false;
  isDisabled = false;
  saving = false;
  deleting = false;

  // Producto seleccionado para edición (null = modo creación)
  selectedProduct: Product | null = null;
  private pendingDto: ProductChangeEvent['product'] | null = null;

  // Confirmación de eliminación
  productToDelete: Product | null = null;

  readonly tableColumns = signal<TableColumn[]>([
    {
      field: 'name',
      header: 'Nombre',
    },
    {
      field: 'price',
      header: 'Precio',
    },
    {
      field: 'stock',
      header: 'Stock',
    },
    {
      field: 'status',
      header: 'Estatus',
    },
    {
      field: 'actions',
      header: 'Acciones',
      width: '180px',
      align: 'center',
      actions: [
        {
          label: 'Ver',
          icon: 'eye',
          severity: 'info',
          tooltip: 'Ver detalles',
          command: (rowData) => this.openDetail(rowData)
        },
        {
          label: 'Historial',
          icon: 'history',
          severity: 'primary',
          tooltip: 'Historial de stock (kardex)',
          command: (rowData) => this.viewHistory(rowData)
        },
        {
          label: 'Editar',
          icon: 'edit',
          severity: 'primary',
          tooltip: 'Editar producto',
          command: (rowData) => this.editProduct(rowData)
        },
        {
          label: 'Eliminar',
          icon: 'delete',
          severity: 'danger',
          tooltip: 'Eliminar producto',
          command: (rowData) => this.confirmDeleteProduct(rowData)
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
    emptyMessage: 'No hay productos registrados',
    tableStyleClass: 'table-hover'
  });
  public data: any = [];
  formSidebarConfig: SidebarConfig = { visible: false, position: 'right', size: 'full' };

  constructor(
    private productsService: ProductsService,
    private messageService: MessageService,
    private router: Router,
  ) {}

  /** Página de detalle del producto (/products/:id) */
  openDetail(rowData: any): void {
    if (!rowData?.id) return;
    this.router.navigate(['/products', rowData.id]);
  }

  /** Abre el kardex del producto: stock por bodega + historial de movimientos */
  viewHistory(rowData: any): void {
    if (!rowData?.id) return;
    this.router.navigate(['/inventory/kardex'], { queryParams: { productId: rowData.id } });
  }

  ngOnInit(): void {
    this.loadProducts();
  }

  openFormSidebar(): void {
    this.selectedProduct = null;
    this.pendingDto = null;
    this.isDisabled = false;
    this.formSidebarConfig.visible = true;
  }

  closeFormSidebar(): void {
    this.formSidebarConfig.visible = false;
    this.selectedProduct = null;
    this.pendingDto = null;
  }

  loadProducts(page: number = 1): void {
    this.loading = true;
    this.error = null;

    const offset = (page - 1) * this.itemsPerPage;

    const queryParams: ProductQueryParams = {
      limit: this.itemsPerPage,
      offset: offset,
      sortField: 'name',
      sortDirection: 'ASC',
    };

    this.productsService.getProductsSummary(queryParams).subscribe({
      next: (response: ApiPaginatedResponse<Product>) => {
        this.products = response.data.result;
        this.hasNext = response.data.hasNext;
        this.currentPage = page;
        this.loading = false;
        this.setTable(response.data.result);
      },
      error: (error) => {
        this.error = 'Error al cargar los productos';
        this.loading = false;
        console.error('Error loading products:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'No se pudieron cargar los productos'
        });
      }
    });
  }

  private setTable(products: Product[]): void {
    this.data = products.map(product => ({
      id: product.id,
      name: product.name,
      price: this.formatPrice(product.price),
      stock: product.stock,
      // /products/summary devuelve `status` ('active' | 'inactive' | 'discontinued'), no `isActive`
      status: this.statusLabel(product),
      sku: product.sku,
      rawPrice: product.price,
      rawStatus: product.isActive
    }));
  }

  private formatPrice(price: number | string | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(price) || 0);
  }

  private statusLabel(product: Product & { status?: string }): string {
    const status = product.status ?? (product.isActive === false ? 'inactive' : 'active');
    return status === 'active' ? 'Activo' : status === 'discontinued' ? 'Descontinuado' : 'Inactivo';
  }

  onProductChange(productEvent: ProductChangeEvent): void {
    this.isDisabled = productEvent.isValid;
    this.pendingDto = productEvent.product;
  }

  viewProduct(rowData: any): void {
    if (!rowData?.id) return;
    this.loading = true;
    this.productsService.getProductById(rowData.id).subscribe({
      next: (response: ApiResponse<Product>) => {
        this.loading = false;
        this.selectedProduct = response.data;
        this.pendingDto = null;
        this.formSidebarConfig.visible = true;
      },
      error: (error) => {
        this.loading = false;
        console.error('Error loading product:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'No se pudo cargar el producto'
        });
      }
    });
  }

  editProduct(rowData: any): void {
    this.viewProduct(rowData);
  }

  confirmDeleteProduct(rowData: any): void {
    const product = this.products.find(p => p.id === rowData.id) || rowData;
    this.productToDelete = product;
  }

  cancelDelete(): void {
    this.productToDelete = null;
  }

  deleteProduct(): void {
    if (!this.productToDelete?.id || this.deleting) return;

    this.deleting = true;
    const id = this.productToDelete.id;

    this.productsService.deleteProduct(id).subscribe({
      next: () => {
        this.deleting = false;
        this.productToDelete = null;
        this.messageService.add({
          severity: 'success',
          summary: 'Éxito',
          detail: 'Producto eliminado con éxito'
        });
        this.loadProducts(this.currentPage);
      },
      error: (error) => {
        this.deleting = false;
        console.error('Error deleting product:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: error?.error?.message || 'No se pudo eliminar el producto'
        });
      }
    });
  }

  saveUser(): void {
    if (!this.pendingDto || !this.isDisabled || this.saving) return;

    this.saving = true;

    const request$ = this.selectedProduct?.id
      ? this.productsService.updateProduct(this.selectedProduct.id, {
          ...this.pendingDto,
          id: this.selectedProduct.id,
        })
      : this.productsService.createProduct(this.pendingDto);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.messageService.add({
          severity: 'success',
          summary: 'Éxito',
          detail: this.selectedProduct?.id ? 'Producto actualizado con éxito' : 'Producto creado con éxito'
        });
        this.closeFormSidebar();
        this.loadProducts(this.currentPage);
      },
      error: (error) => {
        this.saving = false;
        console.error('Error guardando producto:', error);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: error?.error?.message || 'Error al guardar el producto'
        });
      }
    });
  }
}
