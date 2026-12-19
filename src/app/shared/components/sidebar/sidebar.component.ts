import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import {
  BarChart3, Boxes, Briefcase, ChevronDown, ChevronsLeft, ChevronsRight, CreditCard, Factory, FileSpreadsheet,
  FileText, LayoutDashboard, LucideAngularModule, Package, Receipt, Settings, ShieldCheck, ShoppingCart, Store,
  Ticket, Truck, UserPlus, Users
} from 'lucide-angular';
import { TooltipModule } from 'primeng/tooltip';
import { Subscription, filter } from 'rxjs';
import { SidebarMenuItem, SidebarSection } from '../../interfaces/menu-item.interface';
import { AuthService } from '../../../services/auth.service';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterModule, TooltipModule, LucideAngularModule],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.scss'
})
export class SidebarComponent implements OnInit, OnDestroy {
  @Input() isExpanded = true;
  /** En móvil el sidebar es un panel superpuesto */
  @Input() isMobile = false;
  @Output() expandRequest = new EventEmitter<void>();
  @Output() toggleRequest = new EventEmitter<void>();
  @Output() navigated = new EventEmitter<void>();

  readonly ChevronDownIcon = ChevronDown;
  readonly CollapseIcon = ChevronsLeft;
  readonly ExpandIcon = ChevronsRight;

  sections: SidebarSection[] = [
    {
      title: 'General',
      items: [
        { label: 'Inicio', icon: LayoutDashboard, routerLink: '/dashboard', exact: true },
      ],
    },
    {
      title: 'Comercial',
      items: [
        {
          label: 'Ventas',
          icon: ShoppingCart,
          items: [
            { label: 'Facturas', icon: FileText, routerLink: '/invoices' },
            { label: 'Cotizaciones', icon: FileSpreadsheet, routerLink: '/quotations' },
            { label: 'Pagos', icon: CreditCard, routerLink: '/payments' },
            { label: 'Tickets', icon: Ticket, routerLink: '/tickets' },
          ],
        },
        {
          label: 'Punto de venta',
          icon: Store,
          items: [
            { label: 'Ventas POS', icon: Receipt, routerLink: '/pos/sales' },
            { label: 'Sesiones de caja', icon: Store, routerLink: '/pos/sessions' },
          ],
        },
        { label: 'Clientes', icon: Users, routerLink: '/customers' },
      ],
    },
    {
      title: 'Operaciones',
      items: [
        { label: 'Productos', icon: Package, routerLink: '/products' },
        {
          label: 'Inventario',
          icon: Boxes,
          items: [
            { label: 'Resumen', icon: Boxes, routerLink: '/inventory', exact: true },
            { label: 'Bodegas', icon: Boxes, routerLink: '/inventory/warehouses' },
            { label: 'Kardex', icon: Boxes, routerLink: '/inventory/kardex' },
          ],
        },
        {
          label: 'Compras',
          icon: Truck,
          items: [
            { label: 'Órdenes de compra', icon: ShoppingCart, routerLink: '/purchase-orders' },
            { label: 'Proveedores', icon: Truck, routerLink: '/suppliers' },
          ],
        },
        {
          label: 'Producción',
          icon: Factory,
          items: [
            { label: 'Recetas', icon: FileSpreadsheet, routerLink: '/production/recipes' },
            { label: 'Órdenes de producción', icon: Factory, routerLink: '/production/orders' },
          ],
        },
        { label: 'Proyectos', icon: Briefcase, routerLink: '/projects' },
      ],
    },
    {
      title: 'Análisis',
      items: [
        { label: 'Reportes', icon: BarChart3, routerLink: '/reporting' },
      ],
    },
    {
      title: 'Administración',
      items: [
        { label: 'Usuarios', icon: UserPlus, routerLink: '/users' },
        { label: 'Configuración', icon: Settings, routerLink: '/config' },
      ],
    },
    {
      title: 'Plataforma',
      superAdminOnly: true,
      items: [
        { label: 'Panel Super Admin', icon: ShieldCheck, routerLink: '/admin' },
      ],
    },
  ];

  currentUrl = '';
  private sub?: Subscription;

  constructor(private router: Router, private authService: AuthService) {}

  get visibleSections(): SidebarSection[] {
    const isSuperAdmin = this.authService.isSuperAdmin;
    return this.sections.filter(s => !s.superAdminOnly || isSuperAdmin);
  }

  ngOnInit(): void {
    this.currentUrl = this.router.url;
    this.expandActiveGroup();

    this.sub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(e => {
        this.currentUrl = e.urlAfterRedirects;
        this.expandActiveGroup();
      });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  /** ¿La ruta del ítem coincide con la URL actual? */
  isActive(item: SidebarMenuItem): boolean {
    if (!item.routerLink) return false;
    const path = this.currentUrl.split('?')[0].split('#')[0];
    if (item.exact) return path === item.routerLink;
    return path === item.routerLink || path.startsWith(item.routerLink + '/');
  }

  isGroupActive(item: SidebarMenuItem): boolean {
    return !!item.items?.some(child => this.isActive(child));
  }

  toggleGroup(item: SidebarMenuItem): void {
    if (!this.isExpanded && !this.isMobile) {
      // En modo compacto: abrir el sidebar y desplegar el grupo
      item.expanded = true;
      this.expandRequest.emit();
      return;
    }
    item.expanded = !item.expanded;
  }

  onNavigate(): void {
    this.navigated.emit();
  }

  private expandActiveGroup(): void {
    this.sections.forEach(section =>
      section.items.forEach(item => {
        if (item.items && this.isGroupActive(item)) {
          item.expanded = true;
        }
      })
    );
  }

  trackByLabel(_: number, item: { label?: string; title?: string }): string | undefined {
    return item.label ?? item.title;
  }
}
