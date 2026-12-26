import { CommonModule } from '@angular/common';
import {
  Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, computed, effect, inject, output, signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, Subscription, of, timer } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap, tap } from 'rxjs/operators';
import {
  LucideAngularModule, Check, Clock, Minus, Package, Percent, Plus, Printer, ScanBarcode, Search, ShoppingCart,
  Trash2, TriangleAlert, UserRound, Wrench, X,
} from 'lucide-angular';
import { ProductsService } from '../../services/products/products.service';
import { CustomersService } from '../../services/customers/customers.service';
import { POSSalesService } from '../../services/pos/pos-sales.service';
import { AuthService } from '../../services/auth.service';
import { Product } from '../../interfaces/product.interfaces';
import { ICustomer } from '../../interfaces/customers/customers.interfaces';
import {
  CreatePOSSaleDto, CreatePOSSaleItemDto, POSSaleResponseDto, POSSaleStatus, calculateSaleTotal,
} from '../../interfaces/pos.interfaces';
import { apiErrorMessage } from '../../shared/utils/http-error.util';
import { printHtml } from '../../shared/utils/print.util';
import { CashierStore } from './cashier.store';
import { CashierPaymentComponent, PaymentResult } from './cashier-payment.component';
import { PAYMENT_METHOD_LABELS, buildReceiptHtml, cartStorageKey, clp } from './cashier.util';

interface CartLine {
  product: Product;
  quantity: number;
  /** Descuento de la línea en % (se envía al backend como monto) */
  discountPct: number;
}

interface CartCustomer {
  id: string;
  name: string;
  rut?: string;
  email?: string;
}

interface HeldSale {
  id: string;
  label: string;
  cart: CartLine[];
  customer: CartCustomer | null;
  heldAt: number;
}

/** Pantalla de venta: catálogo a la izquierda y la venta actual a la derecha */
@Component({
  selector: 'app-cashier-sale',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, CashierPaymentComponent],
  templateUrl: './cashier-sale.component.html',
})
export class CashierSaleComponent implements OnInit, OnDestroy {
  private readonly store = inject(CashierStore);
  private readonly productsApi = inject(ProductsService);
  private readonly customersApi = inject(CustomersService);
  private readonly salesApi = inject(POSSalesService);
  private readonly auth = inject(AuthService);

  readonly SearchIcon = Search;
  readonly ScanIcon = ScanBarcode;
  readonly CartIcon = ShoppingCart;
  readonly PlusIcon = Plus;
  readonly MinusIcon = Minus;
  readonly TrashIcon = Trash2;
  readonly CloseIcon = X;
  readonly PackageIcon = Package;
  readonly ServiceIcon = Wrench;
  readonly UserIcon = UserRound;
  readonly PercentIcon = Percent;
  readonly HoldIcon = Clock;
  readonly CheckIcon = Check;
  readonly PrintIcon = Printer;
  readonly AlertIcon = TriangleAlert;
  readonly money = clp;
  readonly methodLabels = PAYMENT_METHOD_LABELS;

  /** Avisa que se cobró una venta (la pantalla principal actualiza los totales de la caja) */
  readonly saleCompleted = output<POSSaleResponseDto>();

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  // ---- Catálogo
  readonly products = signal<Product[]>([]);
  readonly loadingCatalog = signal(true);
  readonly catalogError = signal<string | null>(null);
  readonly hasMore = signal(false);
  readonly search = signal('');
  readonly category = signal('');
  /** Categorías de los productos disponibles (se arma con la primera carga, sin filtros) */
  readonly categories = signal<string[]>([]);

  // ---- Venta actual
  readonly cart = signal<CartLine[]>([]);
  readonly customer = signal<CartCustomer | null>(null);
  readonly held = signal<HeldSale[]>([]);
  readonly discountOpen = signal<string | null>(null);
  readonly confirmClear = signal(false);
  readonly showHeld = signal(false);

  // ---- Cliente
  readonly showCustomerDialog = signal(false);
  readonly customerResults = signal<ICustomer[]>([]);
  readonly searchingCustomers = signal(false);
  customerTerm = '';

  // ---- Cobro
  readonly paying = signal(false);
  readonly submitting = signal(false);
  readonly paymentError = signal<string | null>(null);
  /** Venta ya creada en el servidor cuyo cobro falló: se reintenta sin duplicarla */
  private pendingSaleId: string | null = null;
  readonly lastSale = signal<POSSaleResponseDto | null>(null);

  private readonly catalogQuery$ = new Subject<{ search: string; category: string }>();
  private readonly customerQuery$ = new Subject<string>();
  private readonly subs = new Subscription();
  private storageKey = '';

  // ==================== DERIVADOS ====================

  readonly items = computed<CreatePOSSaleItemDto[]>(() =>
    this.cart().map(line => {
      const gross = line.quantity * line.product.price;
      const discount = Math.round((gross * (line.discountPct || 0)) / 100);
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
  readonly total = computed(() => this.totals().total);
  readonly units = computed(() => this.cart().reduce((sum, l) => sum + l.quantity, 0));

  constructor() {
    // La venta en curso y las ventas en espera sobreviven a un refresco de la página
    effect(() => {
      const state = { cart: this.cart(), customer: this.customer(), held: this.held() };
      if (!this.storageKey) return;
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(state));
      } catch {
        // sin almacenamiento disponible: la venta sigue funcionando sin respaldo
      }
    });
  }

  ngOnInit(): void {
    this.storageKey = cartStorageKey(this.store.session()?.id || '');
    this.restore();

    this.subs.add(
      this.catalogQuery$
        .pipe(
          debounceTime(250),
          distinctUntilChanged((a, b) => a.search === b.search && a.category === b.category),
          tap(() => { this.loadingCatalog.set(true); this.catalogError.set(null); }),
          switchMap(query =>
            this.productsApi.getPosCatalog({ search: query.search, category: query.category }).pipe(
              catchError(err => {
                this.catalogError.set(apiErrorMessage(err, 'No se pudo cargar el catálogo'));
                return of({ result: [] as Product[], hasNext: false });
              }),
              tap(page => {
                // Las categorías se toman de la carga sin filtros; filtrando se mantienen
                if (!query.search && !query.category) {
                  this.categories.set([...new Set(page.result.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')));
                }
              })
            )
          )
        )
        .subscribe(page => {
          this.products.set(page.result);
          this.hasMore.set(page.hasNext);
          this.loadingCatalog.set(false);
        })
    );

    this.subs.add(
      this.customerQuery$
        .pipe(
          debounceTime(250),
          distinctUntilChanged(),
          tap(() => this.searchingCustomers.set(true)),
          switchMap(term =>
            this.customersApi.getCustomers({ limit: 8, offset: 0, search: term || undefined }).pipe(
              catchError(() => of(null))
            )
          )
        )
        .subscribe(response => {
          this.customerResults.set(response?.data?.result ?? []);
          this.searchingCustomers.set(false);
        })
    );

    this.loadCatalog();
    queueMicrotask(() => this.searchInput?.nativeElement.focus());
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  private restore(): void {
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || 'null');
      if (!saved) return;
      if (Array.isArray(saved.cart)) this.cart.set(saved.cart);
      if (saved.customer) this.customer.set(saved.customer);
      if (Array.isArray(saved.held)) this.held.set(saved.held);
    } catch {
      // respaldo ilegible: se parte con la venta vacía
    }
  }

  // ==================== ATAJOS ====================

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (this.paying() || this.lastSale() || this.showCustomerDialog()) {
      // Con la confirmación de venta abierta, Enter inicia la siguiente
      if (this.lastSale() && event.key === 'Enter') {
        event.preventDefault();
        this.newSale();
      }
      return;
    }
    if (event.key === 'F2') {
      event.preventDefault();
      this.searchInput?.nativeElement.focus();
    } else if (event.key === 'F9') {
      event.preventDefault();
      this.openPayment();
    }
  }

  // ==================== CATÁLOGO ====================

  loadCatalog(): void {
    this.catalogQuery$.next({ search: this.search().trim(), category: this.category() });
  }

  onSearch(term: string): void {
    this.search.set(term);
    this.loadCatalog();
  }

  selectCategory(category: string): void {
    this.category.set(category);
    this.loadCatalog();
  }

  /** Enter en el buscador (lector de código de barras): coincidencia exacta o resultado único → al carro */
  onSearchEnter(): void {
    const term = this.search().trim().toLowerCase();
    if (!term) return;

    const list = this.products();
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

  quantityInCart(productId?: string): number {
    return this.cart().find(l => l.product.id === productId)?.quantity ?? 0;
  }

  /** Unidades que se pueden seguir agregando (sin descontar lo que ya está en la venta) */
  available(p: Product): number {
    return (p.stock || 0) - this.quantityInCart(p.id);
  }

  canAdd(p: Product): boolean {
    if (this.isService(p) || p.allowNegativeStock) return true;
    return this.available(p) > 0;
  }

  stockLabel(p: Product): string {
    if (this.isService(p)) return p.productType === 'digital' ? 'Digital' : 'Servicio';
    const left = this.available(p);
    if (left <= 0) return p.allowNegativeStock ? 'Bajo pedido' : 'Sin stock';
    const unit = !p.unit || p.unit.toLowerCase() === 'unidad' ? 'u.' : p.unit;
    return `${left.toLocaleString('es-CL')} ${unit}`;
  }

  stockClass(p: Product): string {
    if (this.isService(p)) return 'info';
    const left = this.available(p);
    if (left <= 0) return p.allowNegativeStock ? 'warning' : 'danger';
    return left <= (p.minStock || 0) ? 'warning' : 'success';
  }

  // ==================== VENTA ACTUAL ====================

  addToCart(product: Product): void {
    if (!this.canAdd(product)) return;
    this.confirmClear.set(false);

    this.cart.update(lines => {
      const existing = lines.find(l => l.product.id === product.id);
      return existing
        ? lines.map(l => (l.product.id === product.id ? { ...l, quantity: l.quantity + 1 } : l))
        : [...lines, { product, quantity: 1, discountPct: 0 }];
    });
  }

  maxQuantity(line: CartLine): number {
    const p = line.product;
    return this.isService(p) || p.allowNegativeStock ? 9999 : Math.max(1, p.stock || 0);
  }

  atLimit(line: CartLine): boolean {
    return line.quantity >= this.maxQuantity(line);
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

  setDiscount(line: CartLine, value: number | string): void {
    const pct = Math.min(100, Math.max(0, Number(value) || 0));
    this.cart.update(lines => lines.map(l => (l.product.id === line.product.id ? { ...l, discountPct: pct } : l)));
  }

  toggleDiscount(line: CartLine): void {
    this.discountOpen.update(current => (current === line.product.id ? null : (line.product.id ?? null)));
  }

  removeLine(line: CartLine): void {
    this.cart.update(lines => lines.filter(l => l.product.id !== line.product.id));
  }

  lineTotal(line: CartLine): number {
    const gross = line.quantity * line.product.price;
    return gross - Math.round((gross * (line.discountPct || 0)) / 100);
  }

  clearCart(): void {
    if (!this.cart().length) return;
    if (!this.confirmClear()) {
      this.confirmClear.set(true);
      return;
    }
    this.resetSale();
  }

  private resetSale(): void {
    this.cart.set([]);
    this.customer.set(null);
    this.discountOpen.set(null);
    this.confirmClear.set(false);
    this.pendingSaleId = null;
  }

  // ==================== VENTAS EN ESPERA ====================

  holdSale(): void {
    if (!this.cart().length) return;
    const n = this.held().length + 1;
    const entry: HeldSale = {
      id: `${Date.now()}`,
      label: this.customer()?.name || `Venta en espera ${n}`,
      cart: this.cart(),
      customer: this.customer(),
      heldAt: Date.now(),
    };
    this.held.update(list => [...list, entry]);
    this.resetSale();
    this.searchInput?.nativeElement.focus();
  }

  resumeSale(entry: HeldSale): void {
    // Si hay una venta en curso, queda en espera en vez de perderse
    if (this.cart().length) this.holdSale();
    this.held.update(list => list.filter(h => h.id !== entry.id));
    this.cart.set(entry.cart);
    this.customer.set(entry.customer);
    this.showHeld.set(false);
  }

  discardHeld(entry: HeldSale): void {
    this.held.update(list => list.filter(h => h.id !== entry.id));
    if (!this.held().length) this.showHeld.set(false);
  }

  heldTotal(entry: HeldSale): number {
    return calculateSaleTotal(
      entry.cart.map(l => ({
        description: l.product.name,
        quantity: l.quantity,
        unitPrice: l.product.price,
        discount: Math.round((l.quantity * l.product.price * (l.discountPct || 0)) / 100),
      }))
    ).total;
  }

  // ==================== CLIENTE ====================

  openCustomerDialog(): void {
    this.customerTerm = '';
    this.customerResults.set([]);
    this.showCustomerDialog.set(true);
    this.customerQuery$.next('');
  }

  onCustomerSearch(term: string): void {
    this.customerTerm = term;
    this.customerQuery$.next(term.trim());
  }

  pickCustomer(c: ICustomer): void {
    this.customer.set({
      id: c.id as string,
      name: (c.fullName || `${c.firstName} ${c.lastName || ''}`).trim(),
      rut: c.rut,
      email: c.email,
    });
    this.showCustomerDialog.set(false);
  }

  clearCustomer(): void {
    this.customer.set(null);
  }

  // ==================== COBRO ====================

  openPayment(): void {
    if (!this.cart().length || this.submitting()) return;
    this.paymentError.set(null);
    this.paying.set(true);
  }

  closePayment(): void {
    if (this.submitting()) return;
    this.paying.set(false);
    this.discardPendingSale();
  }

  /** Si el cobro falló y se abandona, la venta que quedó abierta en el servidor se anula */
  private discardPendingSale(): void {
    const id = this.pendingSaleId;
    this.pendingSaleId = null;
    if (id) this.salesApi.cancelSale(id, { reason: 'Cobro abandonado por el cajero' }).subscribe({ error: () => undefined });
  }

  onPaid(payment: PaymentResult): void {
    const session = this.store.session();
    const companyId = this.auth.tenantId;
    if (!session || !companyId) {
      this.paymentError.set('No hay una caja abierta. Vuelve a abrir la caja para vender.');
      return;
    }

    const cashierId = this.store.cashierId();
    const cashierName = this.store.cashierName();
    const customer = this.customer();

    const body = {
      paymentMethod: payment.method,
      amountReceived: payment.amountReceived,
      paymentDetails: payment.paymentDetails,
      transactionReference: payment.reference,
    };

    this.submitting.set(true);
    this.paymentError.set(null);

    const request$ = this.pendingSaleId
      ? this.salesApi.update(this.pendingSaleId, body)
      : this.salesApi.create({
          companyId,
          sessionId: session.id,
          customerId: customer?.id,
          customerData: customer ? { name: customer.name, rut: customer.rut, email: customer.email } : undefined,
          cashierId,
          cashierName,
          items: this.items(),
          ...body,
        } as CreatePOSSaleDto);

    request$.subscribe({
      next: sale => {
        this.pendingSaleId = sale.id;
        this.salesApi.completeSale(sale.id, { cashierId, cashierName }).subscribe({
          next: completed => this.onCompleted(completed),
          error: err => {
            this.submitting.set(false);
            this.paymentError.set(`No se pudo completar la venta ${sale.saleNumber}: ${apiErrorMessage(err, 'error desconocido')}`);
          },
        });
      },
      error: err => {
        this.submitting.set(false);
        this.paymentError.set(apiErrorMessage(err, 'No se pudo registrar la venta'));
      },
    });
  }

  private onCompleted(sale: POSSaleResponseDto): void {
    this.submitting.set(false);
    this.paying.set(false);
    this.pendingSaleId = null;
    this.lastSale.set(sale);
    this.resetSale();
    this.saleCompleted.emit(sale);

    // El ticket y el stock se procesan en segundo plano: se vuelve a leer la venta y el catálogo
    timer(1500).subscribe(() => {
      this.salesApi.getById(sale.id).subscribe({
        next: fresh => { if (this.lastSale()?.id === fresh.id) this.lastSale.set(fresh); },
        error: () => undefined,
      });
      this.loadCatalog();
    });
  }

  readonly lastSaleSettled = computed(() => {
    const sale = this.lastSale();
    return !!sale && sale.status !== POSSaleStatus.AWAITING_INVOICE;
  });

  newSale(): void {
    this.lastSale.set(null);
    this.searchInput?.nativeElement.focus();
  }

  printReceipt(sale: POSSaleResponseDto): void {
    printHtml(buildReceiptHtml(sale, this.store.companyName(), this.store.terminal().name), `Ticket ${sale.saleNumber}`);
  }
}
