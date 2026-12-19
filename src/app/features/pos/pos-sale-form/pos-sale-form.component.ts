import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged, switchMap, tap, catchError } from 'rxjs/operators';
import { of } from 'rxjs';
import { TooltipModule } from 'primeng/tooltip';
import {
  ArrowLeft, Banknote, CircleAlert, CreditCard, Landmark, LucideAngularModule, Minus, Package, Plus, ScanBarcode,
  Search, ShoppingCart, Store, Trash2, UserRound, Wallet, Wrench, X
} from 'lucide-angular';

import { POSSalesService } from '../../../services/pos/pos-sales.service';
import { POSSessionsService } from '../../../services/pos/pos-sessions.service';
import { ProductsService } from '../../../services/products/products.service';
import { AuthService } from '../../../services/auth.service';
import { Product } from '../../../interfaces/product.interfaces';
import {
  CreatePOSSaleDto,
  CreatePOSSaleItemDto,
  POSPaymentMethod,
  POSSessionResponseDto,
  calculateSaleTotal,
} from '../../../interfaces/pos.interfaces';

interface CartLine {
  product: Product;
  quantity: number;
  /** Descuento de la línea en % (se envía al backend como monto) */
  discountPct: number;
}

const clp = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });

@Component({
  selector: 'app-pos-sale-form',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TooltipModule, LucideAngularModule],
  templateUrl: './pos-sale-form.component.html',
  styleUrl: './pos-sale-form.component.scss'
})
export class POSSaleFormComponent implements OnInit, OnDestroy {
  readonly BackIcon = ArrowLeft;
  readonly SearchIcon = Search;
  readonly ScanIcon = ScanBarcode;
  readonly CartIcon = ShoppingCart;
  readonly PlusIcon = Plus;
  readonly MinusIcon = Minus;
  readonly TrashIcon = Trash2;
  readonly CloseIcon = X;
  readonly PackageIcon = Package;
  readonly ServiceIcon = Wrench;
  readonly StoreIcon = Store;
  readonly AlertIcon = CircleAlert;
  readonly UserIcon = UserRound;

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  readonly paymentMethods: { value: POSPaymentMethod; label: string; icon: any }[] = [
    { value: POSPaymentMethod.CASH, label: 'Efectivo', icon: Banknote },
    { value: POSPaymentMethod.CARD, label: 'Tarjeta', icon: CreditCard },
    { value: POSPaymentMethod.TRANSFER, label: 'Transferencia', icon: Landmark },
    { value: POSPaymentMethod.OTHER, label: 'Otro', icon: Wallet },
  ];

  // Catálogo
  readonly products = signal<Product[]>([]);
  readonly loadingCatalog = signal(true);
  readonly catalogError = signal<string | null>(null);
  readonly search = signal('');
  readonly category = signal<string>('');
  readonly typeFilter = signal<'all' | 'physical' | 'service'>('all');

  // Venta
  readonly cart = signal<CartLine[]>([]);
  readonly paymentMethod = signal<POSPaymentMethod>(POSPaymentMethod.CASH);
  readonly amountReceived = signal<number | null>(null);
  transactionReference = '';
  notes = '';
  readonly showCustomer = signal(false);
  customerName = '';
  customerRut = '';

  // Sesión de caja
  readonly session = signal<POSSessionResponseDto | null>(null);
  readonly sessionChecked = signal(false);

  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);

  private search$ = new Subject<string>();
  private subs = new Subscription();

  // ==================== DERIVADOS ====================

  readonly categories = computed(() => {
    const set = new Set(this.products().map(p => p.category).filter(Boolean));
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  });

  readonly visibleProducts = computed(() => {
    const cat = this.category();
    const type = this.typeFilter();
    return this.products().filter(p => {
      if (cat && p.category !== cat) return false;
      if (type === 'service' && !this.isService(p)) return false;
      if (type === 'physical' && this.isService(p)) return false;
      return true;
    });
  });

  readonly items = computed<CreatePOSSaleItemDto[]>(() =>
    this.cart().map(line => {
      const gross = line.quantity * line.product.price;
      const discount = Math.round(gross * (line.discountPct || 0) / 100);
      return {
        productId: line.product.id,
        description: line.product.name,
        sku: line.product.sku || undefined,
        barcode: line.product.barcode || undefined,
        unit: line.product.unit || undefined,
        quantity: line.quantity,
        unitPrice: line.product.price,
        discount: discount || undefined,
        discountPercentage: line.discountPct || undefined,
      };
    })
  );

  readonly totals = computed(() => calculateSaleTotal(this.items()));

  readonly unitsInCart = computed(() => this.cart().reduce((s, l) => s + l.quantity, 0));

  readonly isCash = computed(() => this.paymentMethod() === POSPaymentMethod.CASH);

  /** Lo que se registra como recibido: en efectivo lo ingresado; en otros medios, el total exacto */
  readonly effectiveReceived = computed(() =>
    this.isCash() ? (this.amountReceived() ?? 0) : this.roundedTotal()
  );

  readonly roundedTotal = computed(() => Math.round(this.totals().total));

  readonly change = computed(() => Math.max(0, this.effectiveReceived() - this.roundedTotal()));

  readonly missing = computed(() => Math.max(0, this.roundedTotal() - this.effectiveReceived()));

  readonly quickAmounts = computed(() => {
    const total = this.roundedTotal();
    if (!total) return [];
    const options = new Set<number>([total]);
    [1000, 5000, 10000, 20000].forEach(step => options.add(Math.ceil(total / step) * step));
    return [...options].sort((a, b) => a - b).slice(0, 5);
  });

  readonly canCharge = computed(() =>
    this.cart().length > 0 && !this.submitting() && this.effectiveReceived() >= this.roundedTotal()
  );

  constructor(
    private salesService: POSSalesService,
    private sessionsService: POSSessionsService,
    private productsService: ProductsService,
    private authService: AuthService,
    private router: Router,
  ) {}

  ngOnInit(): void {
    this.loadSession();

    this.subs.add(
      this.search$
        .pipe(
          debounceTime(250),
          distinctUntilChanged(),
          tap(() => {
            this.loadingCatalog.set(true);
            this.catalogError.set(null);
          }),
          switchMap(term =>
            this.productsService.getSalesCatalog(term).pipe(
              catchError(err => {
                this.catalogError.set(err?.status === 0 ? 'No se pudo conectar con el servidor.' : 'No se pudo cargar el catálogo.');
                return of([] as Product[]);
              })
            )
          )
        )
        .subscribe(products => {
          this.products.set(products);
          this.loadingCatalog.set(false);
          if (this.category() && !products.some(p => p.category === this.category())) {
            this.category.set('');
          }
        })
    );

    // Carga inicial (sin término)
    this.search$.next('');
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  /** Atajo: "/" enfoca el buscador */
  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName);
    if (event.key === '/' && !typing) {
      event.preventDefault();
      this.searchInput?.nativeElement.focus();
    }
  }

  private loadSession(): void {
    this.sessionsService.getOpenSessions().subscribe({
      next: sessions => {
        this.session.set(sessions?.[0] ?? null);
        this.sessionChecked.set(true);
      },
      error: () => this.sessionChecked.set(true),
    });
  }

  // ==================== CATÁLOGO ====================

  onSearch(term: string): void {
    this.search.set(term);
    this.search$.next(term);
  }

  /**
   * Enter en el buscador (lector de código de barras): si hay coincidencia exacta
   * por código de barras o SKU, o un único resultado, se agrega directo al carro.
   */
  onSearchEnter(): void {
    const term = this.search().trim().toLowerCase();
    if (!term) return;

    const list = this.visibleProducts();
    const exact = list.find(p => (p.barcode || '').toLowerCase() === term || (p.sku || '').toLowerCase() === term);
    const target = exact ?? (list.length === 1 ? list[0] : null);

    if (target && this.canAdd(target)) {
      this.addToCart(target);
      this.onSearch('');
    }
  }

  clearSearch(): void {
    this.onSearch('');
    this.searchInput?.nativeElement.focus();
  }

  isService(p: Product): boolean {
    return p.productType === 'service' || p.productType === 'digital';
  }

  /** Productos físicos sin stock (y sin permitir negativo) no se pueden vender */
  canAdd(p: Product): boolean {
    if (this.isService(p) || p.allowNegativeStock) return true;
    return this.quantityInCart(p.id) < (p.stock || 0);
  }

  stockLabel(p: Product): string {
    if (this.isService(p)) return p.productType === 'digital' ? 'Digital' : 'Servicio';
    const available = (p.stock || 0) - this.quantityInCart(p.id);
    if (available <= 0) return p.allowNegativeStock ? 'Bajo pedido' : 'Sin stock';
    return `${available.toLocaleString('es-CL')} ${p.unit || 'u.'}`;
  }

  stockClass(p: Product): string {
    if (this.isService(p)) return 'info';
    const available = (p.stock || 0) - this.quantityInCart(p.id);
    if (available <= 0) return p.allowNegativeStock ? 'warning' : 'danger';
    return available <= (p.minStock || 0) ? 'warning' : 'success';
  }

  // ==================== CARRO ====================

  quantityInCart(productId?: string): number {
    return this.cart().find(l => l.product.id === productId)?.quantity ?? 0;
  }

  addToCart(product: Product): void {
    if (!this.canAdd(product)) return;
    this.error.set(null);

    this.cart.update(lines => {
      const existing = lines.find(l => l.product.id === product.id);
      if (existing) {
        return lines.map(l => (l.product.id === product.id ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [...lines, { product, quantity: 1, discountPct: 0 }];
    });
  }

  maxQuantity(line: CartLine): number {
    const p = line.product;
    if (this.isService(p) || p.allowNegativeStock) return 9999;
    return Math.max(1, p.stock || 0);
  }

  setQuantity(line: CartLine, value: number | string): void {
    const qty = Math.trunc(Number(value));
    if (!Number.isFinite(qty)) return;
    if (qty <= 0) {
      this.removeLine(line);
      return;
    }
    const bounded = Math.min(qty, this.maxQuantity(line));
    this.cart.update(lines => lines.map(l => (l.product.id === line.product.id ? { ...l, quantity: bounded } : l)));
  }

  increment(line: CartLine): void {
    this.setQuantity(line, line.quantity + 1);
  }

  decrement(line: CartLine): void {
    this.setQuantity(line, line.quantity - 1);
  }

  setDiscount(line: CartLine, value: number | string): void {
    const pct = Math.min(100, Math.max(0, Number(value) || 0));
    this.cart.update(lines => lines.map(l => (l.product.id === line.product.id ? { ...l, discountPct: pct } : l)));
  }

  removeLine(line: CartLine): void {
    this.cart.update(lines => lines.filter(l => l.product.id !== line.product.id));
  }

  clearCart(): void {
    this.cart.set([]);
    this.amountReceived.set(null);
    this.error.set(null);
  }

  lineTotal(line: CartLine): number {
    const gross = line.quantity * line.product.price;
    return gross - Math.round(gross * (line.discountPct || 0) / 100);
  }

  atStockLimit(line: CartLine): boolean {
    return !this.isService(line.product) && !line.product.allowNegativeStock && line.quantity >= (line.product.stock || 0);
  }

  // ==================== PAGO ====================

  setPaymentMethod(method: POSPaymentMethod): void {
    this.paymentMethod.set(method);
    this.error.set(null);
  }

  setReceived(value: number | string | null): void {
    const n = value === null || value === '' ? null : Number(value);
    this.amountReceived.set(n !== null && Number.isFinite(n) ? n : null);
  }

  // ==================== COBRO ====================

  charge(): void {
    if (!this.canCharge()) {
      if (this.missing() > 0) this.error.set(`Falta recibir ${this.money(this.missing())} para completar el pago.`);
      return;
    }

    const user = this.authService.currentUser;
    const cashierId = user?.id;
    const cashierName = this.authService.getUserDisplayName(user) || undefined;
    const companyId = this.authService.tenantId;

    if (!companyId) {
      this.error.set('No se encontró la empresa de la sesión. Vuelve a iniciar sesión.');
      return;
    }

    const dto: CreatePOSSaleDto = {
      companyId,
      sessionId: this.session()?.id,
      paymentMethod: this.paymentMethod(),
      amountReceived: this.effectiveReceived(),
      transactionReference: this.transactionReference.trim() || undefined,
      notes: this.notes.trim() || undefined,
      cashierId,
      cashierName,
      customerData: this.showCustomer() && this.customerName.trim()
        ? { name: this.customerName.trim(), rut: this.customerRut.trim() || undefined }
        : undefined,
      items: this.items(),
    } as CreatePOSSaleDto;

    this.submitting.set(true);
    this.error.set(null);

    this.salesService.create(this.clean(dto)).subscribe({
      next: sale => {
        this.salesService.completeSale(sale.id, { cashierId, cashierName }).subscribe({
          next: completed => {
            this.submitting.set(false);
            this.router.navigate(['/pos/sales', completed.id]);
          },
          error: err => {
            this.submitting.set(false);
            // La venta quedó creada (abierta): se informa y se lleva al detalle
            this.error.set(`La venta ${sale.saleNumber} se creó pero no se pudo completar: ${this.message(err)}`);
          },
        });
      },
      error: err => {
        this.submitting.set(false);
        this.error.set(this.message(err));
      },
    });
  }

  goBack(): void {
    this.router.navigate(['/pos/sales']);
  }

  // ==================== HELPERS ====================

  money(value: number | null | undefined): string {
    return clp.format(Math.round(Number(value) || 0));
  }

  trackProduct = (_: number, p: Product) => p.id;

  private message(err: any): string {
    if (err?.status === 0) return 'No se pudo conectar con el servidor.';
    const m = err?.error?.message;
    if (Array.isArray(m)) return m.join('. ');
    return (typeof m === 'string' && m) || 'No se pudo registrar la venta.';
  }

  /** El backend rechaza campos vacíos/desconocidos (forbidNonWhitelisted) */
  private clean<T extends object>(obj: T): T {
    return JSON.parse(JSON.stringify(obj, (_, v) => (v === '' || v === null ? undefined : v)));
  }
}
