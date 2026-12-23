import { Component, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { TenantConfigService } from '../../../services/tenant-config/tenant-config.service';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { Boxes, CircleCheck, Globe, Percent, Settings, ShoppingCart, TriangleAlert, LucideAngularModule } from 'lucide-angular';

@Component({
  selector: 'app-config-init',
  standalone: true,
  imports: [
    CommonModule,
    ButtonLibComponent,
    LucideAngularModule
  ],
  templateUrl: './config-init.component.html',
  styleUrl: './config-init.component.scss'
})
export class ConfigInitComponent {
  readonly SettingsIcon = Settings;
  readonly CheckIcon = CircleCheck;
  readonly AlertIcon = TriangleAlert;

  /** Lo que crea la configuración por defecto (coincide con la del backend) */
  readonly defaults = [
    { icon: Percent, title: 'Impuestos', text: 'IVA 19% con precios que ya lo incluyen.' },
    { icon: ShoppingCart, title: 'Ventas', text: 'Efectivo, transferencia y tarjetas. Plazos de contado, 30 y 60 días.' },
    { icon: Boxes, title: 'Inventario', text: 'Control de stock activo y redondeo de precios a .990.' },
    { icon: Globe, title: 'General', text: 'Pesos chilenos (CLP), zona horaria de Santiago y fechas DD/MM/AAAA.' },
  ];

  loading = signal<boolean>(false);
  error = signal<string | null>(null);

  constructor(
    private configService: TenantConfigService,
    private router: Router
  ) {}

  initializeConfig(): void {
    if (this.loading()) return;

    this.loading.set(true);
    this.error.set(null);

    this.configService.initializeConfig().subscribe({
      next: () => {
        this.loading.set(false);
        this.router.navigate(['/config']);
      },
      error: (error) => {
        this.loading.set(false);
        if (error.status === 409) {
          // Ya existe: se lleva al usuario a la pantalla de configuración
          this.router.navigate(['/config']);
        } else {
          this.error.set(apiErrorMessage(error, 'No se pudo crear la configuración'));
        }
      }
    });
  }
}
