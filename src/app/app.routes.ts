import { Routes } from '@angular/router';
import { LoginComponent } from './features/login/login.component';
import { CompaniesComponent } from './features/companies/companies.component';
import { authGuard, publicGuard } from './guards/auth.guard';
import { superAdminGuard } from './guards/super-admin.guard';

export const routes: Routes = [
  { 
    path: 'login', 
    component: LoginComponent,
    canActivate: [publicGuard] // Solo accesible si NO está autenticado
  },
  {
    path: '',
    canActivate: [authGuard], // Proteger todas las rutas hijas
    children: [
      {
        path: 'dashboard',
        loadComponent: () => import('./features/dashboard/dashboard.component').then(m => m.DashboardComponent),
        title: 'Inicio · ERP Pyme',
      },
      {
        path: 'inventory',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/inventory/overview/inventory-overview.component').then(m => m.InventoryOverviewComponent),
            title: 'Inventario · ERP Pyme',
          },
          {
            path: 'warehouses',
            loadComponent: () => import('./features/inventory/warehouses/warehouses.component').then(m => m.WarehousesComponent),
            title: 'Bodegas · ERP Pyme',
          },
          {
            path: 'warehouses/:id',
            loadComponent: () => import('./features/inventory/warehouse-detail/warehouse-detail.component').then(m => m.WarehouseDetailComponent),
            title: 'Detalle de bodega · ERP Pyme',
          },
          {
            path: 'kardex',
            loadComponent: () => import('./features/inventory/kardex/product-kardex.component').then(m => m.ProductKardexComponent),
            title: 'Kardex · ERP Pyme',
          },
        ]
      },
      {
        path: 'companies',
        loadComponent: () => import('./features/companies/companies.component').then(m => m.CompaniesComponent),
      },
      {
        path: 'products',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/products/products.component').then(m => m.ProductsComponent),
          },
          {
            path: ':id',  
            loadComponent: () => import('./features/products/product-detail/product-detail.component').then(m => m.ProductDetailComponent),
          }
        ]
        
      },
      {
        path: 'customers',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/customers/customers.component').then(m => m.CustomersComponent),
          },
          {
            path: ':id',  
            loadComponent: () => import('./features/customers/customer-detail/customer-detail.component').then(m => m.CustomerDetailComponent),
          }
        ]
      },
      {
        path: 'users',
        loadComponent: () => import('./features/users/users.component').then(m => m.UsersComponent),
      },
      {
        path: 'suppliers',
        loadComponent: () => import('./features/suppliers/suppliers.component').then(m => m.SuppliersComponent),
      },
      {
        path: 'invoices',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/invoices/invoices.component').then(m => m.InvoicesComponent),
          },
          {
            path: 'new',
            loadComponent: () => import('./features/invoices/invoice-form/invoice-form.component').then(m => m.InvoiceFormComponent),
          },
          {
            path: ':id',
            loadComponent: () => import('./features/invoices/invoice-detail/invoice-detail.component').then(m => m.InvoiceDetailComponent),
          },
          {
            path: ':id/edit',
            loadComponent: () => import('./features/invoices/invoice-form/invoice-form.component').then(m => m.InvoiceFormComponent),
          }
        ]
      },
      {
        path: 'payments',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/payments/payments.component').then(m => m.PaymentsComponent),
          },
          {
            path: 'new',
            loadComponent: () => import('./features/payments/payment-form/payment-form.component').then(m => m.PaymentFormComponent),
          },
          {
            path: ':id',
            loadComponent: () => import('./features/payments/payment-detail/payment-detail.component').then(m => m.PaymentDetailComponent),
          },
          {
            path: ':id/edit',
            loadComponent: () => import('./features/payments/payment-form/payment-form.component').then(m => m.PaymentFormComponent),
          }
        ]
      },
      {
        path: 'purchase-orders',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/purchase-orders/purchase-orders.component').then(m => m.PurchaseOrdersComponent),
          },
          {
            path: 'new',
            loadComponent: () => import('./features/purchase-orders/purchase-order-form/purchase-order-form.component').then(m => m.PurchaseOrderFormComponent),
          },
          {
            path: ':id',
            loadComponent: () => import('./features/purchase-orders/purchase-order-detail/purchase-order-detail.component').then(m => m.PurchaseOrderDetailComponent),
          },
          {
            path: ':id/edit',
            loadComponent: () => import('./features/purchase-orders/purchase-order-form/purchase-order-form.component').then(m => m.PurchaseOrderFormComponent),
          }
        ]
      },
      {
        path: 'quotations',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/quotations/quotations.component').then(m => m.QuotationsComponent),
          },
          {
            path: 'new',
            loadComponent: () => import('./features/quotations/quotation-form/quotation-form.component').then(m => m.QuotationFormComponent),
          },
          {
            path: ':id',
            loadComponent: () => import('./features/quotations/quotation-detail/quotation-detail.component').then(m => m.QuotationDetailComponent),
          },
          {
            path: ':id/edit',
            loadComponent: () => import('./features/quotations/quotation-form/quotation-form.component').then(m => m.QuotationFormComponent),
          }
        ]
      },
      {
        path: 'projects',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/projects/projects.component').then(m => m.ProjectsComponent),
          },
          {
            path: 'new',
            loadComponent: () => import('./features/projects/project-form/project-form.component').then(m => m.ProjectFormComponent),
          },
          {
            path: ':id',
            loadComponent: () => import('./features/projects/project-detail/project-detail.component').then(m => m.ProjectDetailComponent),
          },
          {
            path: ':id/edit',
            loadComponent: () => import('./features/projects/project-form/project-form.component').then(m => m.ProjectFormComponent),
          }
        ]
      },
      {
        path: 'production',
        children: [
          {
            path: 'recipes',
            children: [
              {
                path: '',
                loadComponent: () => import('./features/production/recipes/recipes.component').then(m => m.RecipesComponent),
              },
              {
                path: 'new',
                loadComponent: () => import('./features/production/recipes/recipe-form/recipe-form.component').then(m => m.RecipeFormComponent),
              },
              {
                path: ':id',
                loadComponent: () => import('./features/production/recipes/recipe-detail/recipe-detail.component').then(m => m.RecipeDetailComponent),
              },
              {
                path: ':id/edit',
                loadComponent: () => import('./features/production/recipes/recipe-form/recipe-form.component').then(m => m.RecipeFormComponent),
              }
            ]
          },
          {
            path: 'orders',
            children: [
              {
                path: '',
                loadComponent: () => import('./features/production/orders/production-orders.component').then(m => m.ProductionOrdersComponent),
              },
              {
                path: 'new',
                loadComponent: () => import('./features/production/orders/production-order-form/production-order-form.component').then(m => m.ProductionOrderFormComponent),
              },
              {
                path: ':id',
                loadComponent: () => import('./features/production/orders/production-order-detail/production-order-detail.component').then(m => m.ProductionOrderDetailComponent),
              }
            ]
          }
        ]
      },
      {
        path: 'reporting',
        loadComponent: () => import('./features/reporting/reporting.component').then(m => m.ReportingComponent),
      },
      {
        path: 'pos',
        children: [
          {
            path: 'sales',
            children: [
              {
                path: '',
                loadComponent: () => import('./features/pos/pos-sales/pos-sales.component').then(m => m.POSSalesComponent),
              },
              {
                path: 'new',
                loadComponent: () => import('./features/pos/pos-sale-form/pos-sale-form.component').then(m => m.POSSaleFormComponent),
              },
              {
                path: ':id',
                loadComponent: () => import('./features/pos/pos-sale-detail/pos-sale-detail.component').then(m => m.POSSaleDetailComponent),
              }
            ]
          },
          {
            path: 'sessions',
            children: [
              {
                path: '',
                loadComponent: () => import('./features/pos/pos-sessions/pos-sessions.component').then(m => m.POSSessionsComponent),
              },
              {
                path: 'open',
                loadComponent: () => import('./features/pos/pos-session-open/pos-session-open.component').then(m => m.POSSessionOpenComponent),
              },
              {
                path: ':id/close',
                loadComponent: () => import('./features/pos/pos-session-close/pos-session-close.component').then(m => m.POSSessionCloseComponent),
              }
            ]
          }
        ]
      },
      {
        path: 'config',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/tenant-config/tenant-config.component').then(m => m.TenantConfigComponent),
          },
          {
            path: 'initialize',
            loadComponent: () => import('./features/tenant-config/config-init/config-init.component').then(m => m.ConfigInitComponent),
          }
        ]
      },
      {
        path: 'tickets',
        children: [
          {
            path: '',
            loadComponent: () => import('./features/tickets/tickets.component').then(m => m.TicketsComponent),
          },
          {
            path: ':id',
            loadComponent: () => import('./features/tickets/ticket-detail/ticket-detail.component').then(m => m.TicketDetailComponent),
          },
          {
            path: ':id/print',
            loadComponent: () => import('./features/tickets/ticket-print/ticket-print.component').then(m => m.TicketPrintComponent),
          }
        ]
      },
      {
        path: 'pucharse',
        loadComponent: () => import('./features/purchase/purchase-summary.component').then(m => m.PurchaseSummaryComponent),
      },
      // Otras rutas protegidas
      { path: '', redirectTo: '/dashboard', pathMatch: 'full' },
    ]
  },
  // ===== MÓDULO ADMIN (SOLO SUPER ADMIN) =====
  {
    path: 'admin',
    loadChildren: () => import('./features/admin/admin.routes').then(m => m.ADMIN_ROUTES),
    canActivate: [authGuard, superAdminGuard], // Requiere estar autenticado Y ser super-admin
    title: 'Admin Panel'
  },
  // Redirección por defecto
  { path: '**', redirectTo: '/dashboard' }
];