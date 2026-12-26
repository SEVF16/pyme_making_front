import { Component, Inject, OnDestroy, OnInit, PLATFORM_ID, inject, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { InputTextModule } from 'primeng/inputtext';
import { ButtonModule } from 'primeng/button';
import {
  ArrowLeft, BarChart3, Boxes, Building2, CircleAlert, CircleCheck, Eye, EyeOff, KeyRound, Lock, LucideAngularModule,
  Mail, Receipt, ShieldCheck
} from 'lucide-angular';
import { Subject, takeUntil } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { AuthService, LoginRequest } from '../../services/auth.service';
import { homeRouteFor } from '../../shared/utils/home-route.util';

const LAST_LOGIN_KEY = 'ui.lastLogin';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Mode = 'login' | 'forgot';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, InputTextModule, ButtonModule, LucideAngularModule],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
})
export class LoginComponent implements OnInit, OnDestroy {
  private fb = inject(FormBuilder);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();
  private readonly isBrowser: boolean;

  readonly MailIcon = Mail;
  readonly LockIcon = Lock;
  readonly CompanyIcon = Building2;
  readonly EyeIcon = Eye;
  readonly EyeOffIcon = EyeOff;
  readonly AlertIcon = CircleAlert;
  readonly CheckIcon = CircleCheck;
  readonly KeyIcon = KeyRound;
  readonly BackIcon = ArrowLeft;

  readonly features = [
    { icon: Receipt, title: 'Ventas y facturación', text: 'Cotizaciones, facturas, boletas, tickets y punto de venta.' },
    { icon: Boxes, title: 'Inventario multi-bodega', text: 'Ingresos, salidas, transferencias y kardex.' },
    { icon: BarChart3, title: 'Reportes en tiempo real', text: 'Indicadores clave para decidir mejor.' },
    { icon: ShieldCheck, title: 'Seguro y multiempresa', text: 'Datos aislados por empresa y por rol.' },
  ];

  readonly mode = signal<Mode>('login');
  readonly isLoading = signal(false);
  readonly showPassword = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly infoMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly year = new Date().getFullYear();

  loginForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
    companyId: ['', [Validators.required, Validators.pattern(UUID_PATTERN)]],
  });

  constructor(@Inject(PLATFORM_ID) platformId: Object) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngOnInit(): void {
    this.restoreLastLogin();

    if (this.route.snapshot.queryParamMap.get('expired')) {
      this.infoMessage.set('Tu sesión expiró. Vuelve a iniciar sesión para continuar.');
    }

    this.authService.authState$
      .pipe(takeUntil(this.destroy$))
      .subscribe(state => {
        if (state.isAuthenticated) {
          this.redirectAfterLogin();
        }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ==================== LOGIN ====================

  onSubmit(): void {
    this.errorMessage.set(null);
    this.successMessage.set(null);

    if (this.mode() === 'forgot') {
      this.requestReset();
      return;
    }

    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }
    if (this.isLoading()) return;

    const credentials: LoginRequest = {
      email: (this.email.value || '').trim().toLowerCase(),
      password: this.password.value || '',
      companyId: (this.companyId.value || '').trim(),
    };

    this.isLoading.set(true);
    this.authService.login(credentials)
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe({
        next: () => {
          this.rememberLogin(credentials.email, credentials.companyId);
          this.infoMessage.set(null);
          // La redirección la gestiona la suscripción a authState$
        },
        error: error => {
          this.errorMessage.set(this.friendlyError(error));
          this.password.reset();
        },
      });
  }

  togglePasswordVisibility(): void {
    this.showPassword.update(v => !v);
  }

  // ==================== RECUPERAR CONTRASEÑA ====================

  setMode(mode: Mode): void {
    this.mode.set(mode);
    this.errorMessage.set(null);
    this.successMessage.set(null);
  }

  private requestReset(): void {
    if (this.email.invalid || this.companyId.invalid) {
      this.email.markAsTouched();
      this.companyId.markAsTouched();
      return;
    }

    this.isLoading.set(true);
    this.authService.requestPasswordReset((this.email.value || '').trim().toLowerCase(), (this.companyId.value || '').trim())
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe({
        next: () => this.successMessage.set('Si el correo está registrado en la empresa, recibirás instrucciones para restablecer tu contraseña.'),
        error: error => this.errorMessage.set(this.friendlyError(error)),
      });
  }

  // ==================== HELPERS ====================

  isInvalid(name: 'email' | 'password' | 'companyId'): boolean {
    const c = this.loginForm.get(name);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  get email() { return this.loginForm.controls.email; }
  get password() { return this.loginForm.controls.password; }
  get companyId() { return this.loginForm.controls.companyId; }

  private redirectAfterLogin(): void {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    const target = returnUrl && returnUrl.startsWith('/') && !returnUrl.startsWith('/login')
      ? returnUrl
      : homeRouteFor(this.authService.currentUser?.role);
    this.router.navigateByUrl(target);
  }

  private friendlyError(error: any): string {
    const status = error?.status;
    if (status === 0) return 'No se pudo conectar con el servidor. Verifica que el backend esté en ejecución.';
    if (status === 401) return 'Correo, contraseña o empresa incorrectos.';
    if (status === 429) return 'Demasiados intentos. Espera unos minutos e intenta nuevamente.';
    return error?.message && error.message !== 'Error desconocido'
      ? error.message
      : 'No pudimos iniciar sesión. Intenta nuevamente.';
  }

  private restoreLastLogin(): void {
    if (!this.isBrowser) return;
    try {
      const raw = localStorage.getItem(LAST_LOGIN_KEY);
      if (!raw) return;
      const last = JSON.parse(raw);
      this.loginForm.patchValue({
        email: last?.email || '',
        companyId: last?.companyId || '',
      });
    } catch {
      // ignorar
    }
  }

  private rememberLogin(email: string, companyId: string): void {
    if (!this.isBrowser) return;
    try {
      localStorage.setItem(LAST_LOGIN_KEY, JSON.stringify({ email, companyId }));
    } catch {
      // ignorar
    }
  }
}
