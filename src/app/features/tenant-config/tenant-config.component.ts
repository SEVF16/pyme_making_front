import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormControl, FormGroup, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { InputSwitchModule } from 'primeng/inputswitch';
import {
  Boxes,
  Check,
  Globe,
  Info,
  Percent,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShoppingCart,
  TriangleAlert,
  LucideAngularModule,
} from 'lucide-angular';
import { TenantConfigService } from '../../services/tenant-config/tenant-config.service';
import {
  TenantConfigResponseDto,
  UpdateTenantConfigDto,
  PaymentMethod,
  PaymentTerm,
  TaxCalculationMode,
  PriceRoundingRule,
  PAYMENT_METHOD_LABELS,
  PAYMENT_TERM_LABELS,
  TAX_MODE_LABELS,
  ROUNDING_RULE_LABELS,
} from '../../interfaces/tenant-config.interfaces';
import { InputComponent } from '../../shared/components/input/input.component';
import { SelectLibComponent, Option } from '../../shared/components/select-lib/select-lib.component';
import { ButtonLibComponent } from '../../shared/components/buttonlib/button-lib.component';
import { apiErrorMessage } from '../../shared/utils/http-error.util';

export type ConfigSection = 'tax' | 'sales' | 'inventory' | 'general';

interface SectionMeta {
  id: ConfigSection;
  title: string;
  /** Texto corto bajo el título en el menú lateral */
  summary: string;
  /** Descripción en el encabezado del panel */
  description: string;
  icon: any;
}

const ALL_SECTIONS: ConfigSection[] = ['tax', 'sales', 'inventory', 'general'];

const CURRENCIES = ['CLP', 'USD', 'EUR', 'CLF', 'ARS', 'PEN', 'COP', 'MXN', 'BRL'];
const CURRENCY_NAMES: Record<string, string> = {
  CLP: 'Peso chileno', USD: 'Dólar estadounidense', EUR: 'Euro', CLF: 'Unidad de fomento',
  ARS: 'Peso argentino', PEN: 'Sol peruano', COP: 'Peso colombiano', MXN: 'Peso mexicano', BRL: 'Real brasileño',
};

const TIMEZONES = [
  'America/Santiago', 'America/Punta_Arenas', 'Pacific/Easter', 'America/Argentina/Buenos_Aires',
  'America/Lima', 'America/Bogota', 'America/Mexico_City', 'America/Sao_Paulo', 'America/Montevideo', 'UTC',
];

const DATE_FORMATS = ['DD/MM/YYYY', 'DD-MM-YYYY', 'DD.MM.YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'];

const LOCALES: Option[] = [
  { value: 'es-CL', label: 'Español (Chile)' },
  { value: 'es-AR', label: 'Español (Argentina)' },
  { value: 'es-PE', label: 'Español (Perú)' },
  { value: 'es-CO', label: 'Español (Colombia)' },
  { value: 'es-MX', label: 'Español (México)' },
  { value: 'es-ES', label: 'Español (España)' },
  { value: 'en-US', label: 'English (United States)' },
  { value: 'pt-BR', label: 'Português (Brasil)' },
];

const ROUNDING_HINTS: Record<string, string> = {
  [PriceRoundingRule.EXACT]: 'Sin redondeo: se cobra el precio calculado, al peso entero.',
  [PriceRoundingRule.TO_990]: 'El precio final se ajusta a un valor terminado en 990 (por ejemplo $12.990).',
  [PriceRoundingRule.TO_000]: 'El precio final se ajusta a miles exactos (por ejemplo $13.000).',
};

const TAX_MODE_HINTS: Record<string, string> = {
  [TaxCalculationMode.INCLUDED]: 'Los precios que ingresas ya incluyen IVA: el neto se calcula hacia atrás.',
  [TaxCalculationMode.EXCLUDED]: 'Los precios son netos: el IVA se suma al total.',
};

type ChoiceControl = 'enabledPaymentMethods' | 'availablePaymentTerms';

@Component({
  selector: 'app-tenant-config',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    InputSwitchModule,
    ToastModule,
    InputComponent,
    SelectLibComponent,
    ButtonLibComponent,
    LucideAngularModule,
  ],
  providers: [MessageService],
  templateUrl: './tenant-config.component.html',
  styleUrl: './tenant-config.component.scss',
})
export class TenantConfigComponent implements OnInit {
  readonly SettingsIcon = Settings;
  readonly RefreshIcon = RefreshCw;
  readonly SaveIcon = Save;
  readonly UndoIcon = RotateCcw;
  readonly CheckIcon = Check;
  readonly AlertIcon = TriangleAlert;
  readonly InfoIcon = Info;

  readonly sections: SectionMeta[] = [
    { id: 'tax', title: 'Impuestos', summary: 'IVA y cálculo de precios', icon: Percent,
      description: 'Cómo se calcula el IVA en los precios, las facturas y las ventas.' },
    { id: 'sales', title: 'Ventas', summary: 'Numeración, pagos y plazos', icon: ShoppingCart,
      description: 'Medios de pago, plazos y numeración de tus documentos de venta.' },
    { id: 'inventory', title: 'Inventario', summary: 'Stock, alertas y redondeo', icon: Boxes,
      description: 'Control de stock, alertas y valores por defecto de tus productos.' },
    { id: 'general', title: 'General', summary: 'Moneda, zona horaria y formato', icon: Globe,
      description: 'Moneda base e idioma, zona horaria y formato de fechas.' },
  ];

  readonly config = signal<TenantConfigResponseDto | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly activeTab = signal<ConfigSection>('tax');

  readonly activeSection = computed(() => this.sections.find(s => s.id === this.activeTab())!);

  taxForm!: FormGroup;
  salesForm!: FormGroup;
  inventoryForm!: FormGroup;
  generalForm!: FormGroup;

  // ===== Opciones =====
  readonly taxModeOptions: Option[] = Object.entries(TAX_MODE_LABELS).map(([value, label]) => ({ value, label }));
  readonly roundingRuleOptions: Option[] = Object.entries(ROUNDING_RULE_LABELS).map(([value, label]) => ({ value, label }));
  readonly paymentMethodChoices = Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value: value as PaymentMethod, label }));
  readonly paymentTermChoices = Object.entries(PAYMENT_TERM_LABELS).map(([value, label]) => ({ value: value as PaymentTerm, label }));

  currencyOptions: Option[] = [];
  timezoneOptions: Option[] = [];
  dateFormatOptions: Option[] = [];
  localeOptions: Option[] = [];

  constructor(
    private fb: FormBuilder,
    private configService: TenantConfigService,
    private router: Router,
    private messageService: MessageService,
  ) {}

  ngOnInit(): void {
    this.initForms();
    this.loadConfig();
  }

  // ======================================================================
  // Formularios
  // ======================================================================

  private initForms(): void {
    this.taxForm = this.fb.group({
      ivaRate: [19, [Validators.required, Validators.min(0), Validators.max(100)]],
      ivaEnabled: [true],
      taxCalculationMode: [TaxCalculationMode.INCLUDED],
    });

    this.salesForm = this.fb.group({
      invoiceSeriesPrefix: ['VENTA', [Validators.required, Validators.maxLength(10)]],
      requireCustomerForInvoice: [true],
      defaultPaymentTerm: [PaymentTerm.IMMEDIATE, Validators.required],
      enabledPaymentMethods: new FormControl<string[]>([PaymentMethod.CASH], { nonNullable: true }),
      availablePaymentTerms: new FormControl<string[]>([PaymentTerm.IMMEDIATE], { nonNullable: true }),
    });

    this.inventoryForm = this.fb.group({
      stockControlEnabled: [true],
      allowNegativeStock: [false],
      lowStockAlertsEnabled: [true],
      defaultMinStock: [5, [Validators.required, Validators.min(0)]],
      priceRoundingRule: [PriceRoundingRule.TO_990],
      defaultProductUnit: ['unidad', Validators.required],
    });

    this.generalForm = this.fb.group({
      baseCurrency: ['CLP', Validators.required],
      timezone: ['America/Santiago', Validators.required],
      dateFormat: ['DD/MM/YYYY', Validators.required],
      locale: ['es-CL', Validators.required],
    });
  }

  formOf(section: ConfigSection): FormGroup {
    return { tax: this.taxForm, sales: this.salesForm, inventory: this.inventoryForm, general: this.generalForm }[section];
  }

  currentForm(): FormGroup {
    return this.formOf(this.activeTab());
  }

  isDirty(section: ConfigSection): boolean {
    return this.formOf(section).dirty;
  }

  /** Carga los valores guardados en los formularios; las secciones indicadas conservan lo que el usuario escribió */
  private patchForms(config: TenantConfigResponseDto, keep: ConfigSection[] = []): void {
    const kept = keep.map(section => ({ section, value: this.formOf(section).getRawValue() }));

    this.taxForm.reset({
      ivaRate: Number(config.tax.ivaRate),
      ivaEnabled: config.tax.ivaEnabled,
      taxCalculationMode: config.tax.calculationMode,
    });

    this.salesForm.reset({
      invoiceSeriesPrefix: config.sales.invoiceSeriesPrefix,
      requireCustomerForInvoice: config.sales.requireCustomer,
      defaultPaymentTerm: config.sales.defaultPaymentTerm,
      enabledPaymentMethods: [...(config.sales.paymentMethods || [])],
      availablePaymentTerms: [...(config.sales.paymentTerms || [])],
    });

    this.inventoryForm.reset({
      stockControlEnabled: config.inventory.stockControlEnabled,
      allowNegativeStock: config.inventory.allowNegativeStock,
      lowStockAlertsEnabled: config.inventory.lowStockAlertsEnabled,
      defaultMinStock: Number(config.inventory.defaultMinStock),
      priceRoundingRule: config.inventory.priceRoundingRule,
      defaultProductUnit: config.inventory.defaultUnit,
    });

    this.generalForm.reset({
      baseCurrency: config.general.currency,
      timezone: config.general.timezone,
      dateFormat: config.general.dateFormat,
      locale: config.general.locale,
    });

    this.buildGeneralOptions(config);

    kept.forEach(({ section, value }) => {
      const form = this.formOf(section);
      form.patchValue(value);
      form.markAsDirty();
    });
  }

  /** Listas curadas; si el valor guardado no está en la lista, se agrega para no perderlo */
  private buildGeneralOptions(config: TenantConfigResponseDto): void {
    const withCurrent = (list: Option[], current: string): Option[] =>
      current && !list.some(o => o.value === current) ? [{ value: current, label: current }, ...list] : list;

    this.currencyOptions = withCurrent(
      CURRENCIES.map(code => ({ value: code, label: `${code} · ${CURRENCY_NAMES[code]}` })),
      config.general.currency,
    );
    this.timezoneOptions = withCurrent(
      TIMEZONES.map(tz => ({ value: tz, label: tz.replace(/_/g, ' ') })),
      config.general.timezone,
    );
    this.dateFormatOptions = withCurrent(
      DATE_FORMATS.map(f => ({ value: f, label: f })),
      config.general.dateFormat,
    );
    this.localeOptions = withCurrent([...LOCALES], config.general.locale);
  }

  // ======================================================================
  // Carga, descarte y guardado
  // ======================================================================

  loadConfig(): void {
    this.loading.set(true);
    this.error.set(null);

    this.configService.getCurrentConfig().subscribe({
      next: config => {
        this.config.set(config);
        this.patchForms(config);
        this.loading.set(false);
      },
      error: error => {
        this.loading.set(false);
        if (error.status === 404) {
          this.router.navigate(['/config/initialize']);
        } else {
          this.error.set(apiErrorMessage(error, 'No se pudo cargar la configuración'));
        }
      },
    });
  }

  setActiveTab(tab: ConfigSection): void {
    this.activeTab.set(tab);
    this.error.set(null);
  }

  private otherDirtySections(section: ConfigSection): ConfigSection[] {
    return ALL_SECTIONS.filter(s => s !== section && this.isDirty(s));
  }

  /** Vuelve la pestaña actual a los valores guardados */
  discard(): void {
    const config = this.config();
    if (!config) return;
    this.patchForms(config, this.otherDirtySections(this.activeTab()));
    this.error.set(null);
  }

  save(): void {
    const section = this.activeTab();
    const form = this.formOf(section);

    if (form.invalid) {
      form.markAllAsTouched();
      this.error.set('Revisa los campos marcados antes de guardar.');
      return;
    }
    if (this.saving()) return;

    this.saving.set(true);
    this.error.set(null);

    this.configService.updateCurrentConfig(this.buildPayload(section)).subscribe({
      next: config => {
        this.config.set(config);
        this.patchForms(config, this.otherDirtySections(section));
        this.saving.set(false);
        this.messageService.add({
          severity: 'success',
          summary: 'Configuración guardada',
          detail: `Se actualizó la sección ${this.activeSection().title.toLowerCase()}.`,
        });
      },
      error: error => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(error, 'No se pudo guardar la configuración'));
      },
    });
  }

  /** Solo los campos de la sección que se está guardando (números como número, no como texto) */
  private buildPayload(section: ConfigSection): UpdateTenantConfigDto {
    const v = this.formOf(section).getRawValue();

    switch (section) {
      case 'tax':
        return {
          ivaRate: Number(v.ivaRate),
          ivaEnabled: v.ivaEnabled,
          taxCalculationMode: v.taxCalculationMode,
        };
      case 'sales':
        return {
          invoiceSeriesPrefix: String(v.invoiceSeriesPrefix).trim(),
          requireCustomerForInvoice: v.requireCustomerForInvoice,
          defaultPaymentTerm: v.defaultPaymentTerm,
          enabledPaymentMethods: v.enabledPaymentMethods,
          availablePaymentTerms: v.availablePaymentTerms,
        };
      case 'inventory':
        return {
          stockControlEnabled: v.stockControlEnabled,
          allowNegativeStock: v.allowNegativeStock,
          lowStockAlertsEnabled: v.lowStockAlertsEnabled,
          defaultMinStock: Number(v.defaultMinStock),
          priceRoundingRule: v.priceRoundingRule,
          defaultProductUnit: String(v.defaultProductUnit).trim(),
        };
      case 'general':
        return {
          baseCurrency: v.baseCurrency,
          timezone: v.timezone,
          dateFormat: v.dateFormat,
          locale: v.locale,
        };
    }
  }

  // ======================================================================
  // Selección múltiple (medios de pago y plazos)
  // ======================================================================

  isSelected(controlName: ChoiceControl, value: string): boolean {
    return (this.salesForm.get(controlName)!.value as string[]).includes(value);
  }

  /** Marca o desmarca una opción; siempre debe quedar al menos una */
  toggleChoice(controlName: ChoiceControl, value: string): void {
    const control = this.salesForm.get(controlName)!;
    const current = control.value as string[];
    const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value];
    if (next.length === 0) return;

    // Se mantiene el orden canónico de las opciones
    const canonical = (controlName === 'enabledPaymentMethods' ? this.paymentMethodChoices : this.paymentTermChoices).map(c => c.value as string);
    control.setValue(canonical.filter(v => next.includes(v)));
    control.markAsDirty();

    // El plazo por defecto debe seguir disponible
    if (controlName === 'availablePaymentTerms') {
      const defaultTerm = this.salesForm.get('defaultPaymentTerm')!;
      const terms = control.value as string[];
      if (!terms.includes(defaultTerm.value)) {
        defaultTerm.setValue(terms[0]);
        defaultTerm.markAsDirty();
      }
    }
  }

  /** Solo se puede elegir como plazo por defecto uno de los disponibles */
  get defaultTermOptions(): Option[] {
    const available = this.salesForm.get('availablePaymentTerms')!.value as string[];
    return this.paymentTermChoices.filter(c => available.includes(c.value)).map(c => ({ value: c.value, label: c.label }));
  }

  // ======================================================================
  // Textos de ayuda y vistas previas
  // ======================================================================

  get taxModeHint(): string {
    return TAX_MODE_HINTS[this.taxForm.get('taxCalculationMode')!.value] || '';
  }

  get roundingHint(): string {
    return ROUNDING_HINTS[this.inventoryForm.get('priceRoundingRule')!.value] || '';
  }

  /** Cómo se desglosa un precio de $10.000 con la configuración que se está editando */
  get taxPreview(): { price: number; net: number; tax: number; total: number; rate: number; enabled: boolean } {
    const price = 10000;
    const v = this.taxForm.getRawValue();
    const rate = Math.min(Math.max(Number(v.ivaRate) || 0, 0), 100);
    const enabled = !!v.ivaEnabled && rate > 0;

    if (!enabled) return { price, net: price, tax: 0, total: price, rate, enabled };

    if (v.taxCalculationMode === TaxCalculationMode.EXCLUDED) {
      const tax = Math.round(price * rate / 100);
      return { price, net: price, tax, total: price + tax, rate, enabled };
    }
    const net = Math.round(price / (1 + rate / 100));
    return { price, net, tax: price - net, total: price, rate, enabled };
  }

  /** Muestra cómo se verán la fecha, el monto y la hora con el formato elegido */
  get generalPreview(): { date: string; amount: string; time: string; valid: boolean } {
    const v = this.generalForm.getRawValue();
    const now = new Date();
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: v.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(now).reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});

      const date = String(v.dateFormat)
        .replace('YYYY', parts['year'])
        .replace('DD', parts['day'])
        .replace('MM', parts['month']);

      const amount = new Intl.NumberFormat(v.locale, {
        style: 'currency', currency: v.baseCurrency, maximumFractionDigits: v.baseCurrency === 'CLP' ? 0 : 2,
      }).format(1234567.89);

      const time = new Intl.DateTimeFormat(v.locale, {
        timeZone: v.timezone, hour: '2-digit', minute: '2-digit',
      }).format(now);

      return { date, amount, time, valid: true };
    } catch {
      return { date: '—', amount: '—', time: '—', valid: false };
    }
  }

  formatMoney(value: number): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(value);
  }

  controlOf(form: FormGroup, name: string): AbstractControl {
    return form.get(name)!;
  }
}
