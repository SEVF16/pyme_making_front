import { CommonModule } from '@angular/common';
import { Component, ElementRef, EventEmitter, HostListener, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { Bell, Building2, ChevronDown, ChevronRight, LogOut, LucideAngularModule, Menu, Settings, UserRound } from 'lucide-angular';
import { TooltipModule } from 'primeng/tooltip';
import { Subscription, filter } from 'rxjs';
import { AuthService, User } from '../../../services/auth.service';
import { InventoryService } from '../../../services/inventory/inventory.service';

interface Crumb {
  label: string;
}

/** Sección y nombre de cada módulo, según el prefijo de la URL */
const ROUTE_LABELS: Array<{ prefix: string; trail: string[] }> = [
  { prefix: '/dashboard', trail: ['Inicio'] },
  { prefix: '/inventory/warehouses', trail: ['Inventario', 'Bodegas'] },
  { prefix: '/inventory/kardex', trail: ['Inventario', 'Kardex'] },
  { prefix: '/inventory', trail: ['Inventario', 'Resumen'] },
  { prefix: '/products', trail: ['Operaciones', 'Productos'] },
  { prefix: '/customers', trail: ['Comercial', 'Clientes'] },
  { prefix: '/invoices', trail: ['Ventas', 'Facturas'] },
  { prefix: '/quotations', trail: ['Ventas', 'Cotizaciones'] },
  { prefix: '/payments', trail: ['Ventas', 'Pagos'] },
  { prefix: '/tickets', trail: ['Ventas', 'Tickets'] },
  { prefix: '/pos/sales', trail: ['Punto de venta', 'Ventas POS'] },
  { prefix: '/pos/sessions', trail: ['Punto de venta', 'Sesiones de caja'] },
  { prefix: '/purchase-orders', trail: ['Compras', 'Órdenes de compra'] },
  { prefix: '/suppliers', trail: ['Compras', 'Proveedores'] },
  { prefix: '/production/recipes', trail: ['Producción', 'Recetas'] },
  { prefix: '/production/orders', trail: ['Producción', 'Órdenes de producción'] },
  { prefix: '/projects', trail: ['Operaciones', 'Proyectos'] },
  { prefix: '/reporting', trail: ['Análisis', 'Reportes'] },
  { prefix: '/users', trail: ['Administración', 'Usuarios'] },
  { prefix: '/config', trail: ['Administración', 'Configuración'] },
  { prefix: '/companies', trail: ['Administración', 'Empresas'] },
  { prefix: '/admin', trail: ['Plataforma', 'Super Admin'] },
];

const ACTION_LABELS: Record<string, string> = {
  new: 'Nuevo',
  edit: 'Editar',
  open: 'Abrir',
  close: 'Cerrar',
  print: 'Imprimir',
  initialize: 'Inicializar',
};

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, RouterModule, TooltipModule, LucideAngularModule],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss'
})
export class HeaderComponent implements OnInit, OnDestroy {
  @Input() sidebarExpanded = true;
  @Output() toggleSidebar = new EventEmitter<void>();

  readonly MenuIcon = Menu;
  readonly BellIcon = Bell;
  readonly ChevronRightIcon = ChevronRight;
  readonly ChevronDownIcon = ChevronDown;
  readonly LogOutIcon = LogOut;
  readonly SettingsIcon = Settings;
  readonly UserIcon = UserRound;
  readonly CompanyIcon = Building2;

  crumbs: Crumb[] = [];
  menuOpen = false;
  stockAlerts = 0;

  user: User | null = null;
  displayName = '';
  initials = '';

  private subs = new Subscription();

  constructor(
    private router: Router,
    private authService: AuthService,
    private inventoryService: InventoryService,
    private elementRef: ElementRef<HTMLElement>,
  ) {}

  ngOnInit(): void {
    this.updateCrumbs(this.router.url);

    this.subs.add(
      this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe(e => {
          this.updateCrumbs(e.urlAfterRedirects);
          this.menuOpen = false;
        })
    );

    this.subs.add(
      this.authService.authState$.subscribe(state => {
        this.user = state.user;
        this.displayName = this.authService.getUserDisplayName(state.user);
        this.initials = this.authService.getUserInitials(state.user);
      })
    );

    this.loadStockAlerts();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  get roleLabel(): string {
    const role = this.user?.role || '';
    const labels: Record<string, string> = {
      'super-admin': 'Super administrador',
      admin: 'Administrador',
      manager: 'Gerente',
      user: 'Usuario',
      employee: 'Colaborador',
      viewer: 'Solo lectura',
    };
    return labels[role] || role || 'Usuario';
  }

  get companyName(): string | null {
    return this.user?.company?.name || this.user?.['companyName'] || null;
  }

  onToggleSidebar(): void {
    this.toggleSidebar.emit();
  }

  toggleMenu(event: Event): void {
    event.stopPropagation();
    this.menuOpen = !this.menuOpen;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (this.menuOpen && !this.elementRef.nativeElement.contains(event.target as Node)) {
      this.menuOpen = false;
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.menuOpen = false;
  }

  goTo(path: string): void {
    this.menuOpen = false;
    this.router.navigate([path]);
  }

  logout(): void {
    this.menuOpen = false;
    this.authService.logout().subscribe(() => {
      this.router.navigate(['/login']);
    });
  }

  private loadStockAlerts(): void {
    this.inventoryService.getOutOfStock().subscribe({
      next: list => (this.stockAlerts = list.length),
      error: () => (this.stockAlerts = 0),
    });
  }

  private updateCrumbs(url: string): void {
    const path = (url || '').split('?')[0].split('#')[0];
    const match = ROUTE_LABELS.find(r => path === r.prefix || path.startsWith(r.prefix + '/'));

    if (!match) {
      this.crumbs = [{ label: 'Inicio' }];
      return;
    }

    const crumbs: Crumb[] = match.trail.map(label => ({ label }));
    const rest = path.slice(match.prefix.length).split('/').filter(Boolean);

    if (rest.length) {
      const last = rest[rest.length - 1];
      crumbs.push({ label: ACTION_LABELS[last] || 'Detalle' });
    }

    this.crumbs = crumbs;
  }
}
