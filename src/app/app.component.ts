import { Component, HostListener, Inject, OnDestroy, OnInit, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { HeaderComponent } from './shared/components/header/header.component';
import { SidebarComponent } from './shared/components/sidebar/sidebar.component';
import { AuthService } from './services/auth.service';
import { ToastModule } from 'primeng/toast';

const SIDEBAR_STORAGE_KEY = 'ui.sidebar.expanded';
const MOBILE_QUERY = '(max-width: 991.98px)';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, HeaderComponent, SidebarComponent, ToastModule],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss']
})
export class AppComponent implements OnInit, OnDestroy {
  sidebarExpanded = true;
  isMobile = false;
  isLoginPage = false;
  isAuthenticated = false;
  /** La pantalla de compra (/pucharse) se muestra a pantalla completa */
  isPucharsePage = false;
  /** La caja (/caja) es una pantalla completa propia, sin menú ni cabecera */
  isCashierPage = false;

  private readonly isBrowser: boolean;
  private subs = new Subscription();

  constructor(
    private authService: AuthService,
    private router: Router,
    @Inject(PLATFORM_ID) platformId: Object
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngOnInit(): void {
    this.checkIfLoginPage(this.router.url);
    this.initLayoutState();

    this.subs.add(
      this.authService.authState$.subscribe(authState => {
        this.isAuthenticated = authState.isAuthenticated;
      })
    );

    this.subs.add(
      this.router.events
        .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
        .subscribe(event => {
          this.checkIfLoginPage(event.urlAfterRedirects);
          // En móvil el menú se cierra al navegar
          if (this.isMobile) this.sidebarExpanded = false;
        })
    );
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  @HostListener('window:resize')
  onResize(): void {
    if (!this.isBrowser) return;
    const mobile = window.matchMedia(MOBILE_QUERY).matches;
    if (mobile !== this.isMobile) {
      this.isMobile = mobile;
      this.sidebarExpanded = mobile ? false : this.readStoredExpanded();
    }
  }

  onToggleSidebar(): void {
    this.setExpanded(!this.sidebarExpanded);
  }

  expandSidebar(): void {
    this.setExpanded(true);
  }

  collapseSidebar(): void {
    this.setExpanded(false);
  }

  onSidebarNavigate(): void {
    if (this.isMobile) this.sidebarExpanded = false;
  }

  private setExpanded(expanded: boolean): void {
    this.sidebarExpanded = expanded;
    if (this.isBrowser && !this.isMobile) {
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(expanded));
      } catch {
        // ignorar
      }
    }
  }

  private initLayoutState(): void {
    if (!this.isBrowser) return;
    this.isMobile = window.matchMedia(MOBILE_QUERY).matches;
    this.sidebarExpanded = this.isMobile ? false : this.readStoredExpanded();
  }

  private readStoredExpanded(): boolean {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  }

  private checkIfLoginPage(url: string): void {
    this.isLoginPage = url === '/login' || url.startsWith('/login?');
    this.isPucharsePage = url.includes('/pucharse');
    this.isCashierPage = url === '/caja' || url.startsWith('/caja?') || url.startsWith('/caja/');
  }
}
