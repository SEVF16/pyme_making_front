import { CommonModule } from '@angular/common';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, map, of } from 'rxjs';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import {
  ArrowLeft, ChevronRight, FilePlus2, FileText, Globe, Mail, MapPin, Pencil, Phone, TriangleAlert, LucideAngularModule,
} from 'lucide-angular';
import { CustomersService } from '../../../services/customers/customers.service';
import { InvoicesService } from '../../../services/invoices/invoices.service';
import { QuotationsService } from '../../../services/quotations/quotations.service';
import { ICreateCustomerDto, ICustomer } from '../../../interfaces/customers/customers.interfaces';
import { InvoiceResponseDto, INVOICE_STATUS_LABELS } from '../../../interfaces/invoice.interfaces';
import { QuotationResponseDto, QUOTATION_STATUS_LABELS } from '../../../interfaces/quotation.interfaces';
import { SidebarViewComponent } from '../../../shared/components/sidebar-view/sidebar-view.component';
import { SidebarConfig } from '../../../shared/components/sidebar-view/interfaces/siderbar-config.interface';
import { ButtonLibComponent } from '../../../shared/components/buttonlib/button-lib.component';
import { CustomerFormComponent } from '../customer-form/customer-form.component';
import { DataChangeEvent } from '../../../shared/interfaces/data-change-event.interface';
import { apiErrorMessage } from '../../../shared/utils/http-error.util';
import { toLocalDate } from '../../../shared/utils/date.util';
import { INVOICE_STATUS_BADGE, QUOTATION_STATUS_BADGE } from '../../../shared/utils/status-badges';

/** La API devuelve más campos que ICustomer */
type CustomerDetail = ICustomer & {
  fullName?: string;
  status?: 'active' | 'inactive' | 'blocked' | string;
  creditLimit?: number;
  loyaltyPoints?: number;
  totalPurchases?: number;
  isSupplier?: boolean;
};

const STATUS_LABELS: Record<string, string> = { active: 'Activo', inactive: 'Inactivo', blocked: 'Bloqueado' };
const STATUS_BADGE: Record<string, string> = { active: 'success', inactive: 'neutral', blocked: 'danger' };
const TYPE_LABELS: Record<string, string> = { individual: 'Persona', business: 'Empresa' };

/**
 * Ficha de cliente: contacto, datos comerciales, facturas y cotizaciones.
 * La edición se hace en un panel lateral dentro de la ficha.
 */
@Component({
  selector: 'app-customer-detail',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, ToastModule, SidebarViewComponent, CustomerFormComponent, ButtonLibComponent],
  providers: [MessageService],
  templateUrl: './customer-detail.component.html',
  styleUrl: './customer-detail.component.scss'
})
export class CustomerDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly customersService = inject(CustomersService);
  private readonly invoicesService = inject(InvoicesService);
  private readonly quotationsService = inject(QuotationsService);
  private readonly messageService = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  readonly BackIcon = ArrowLeft;
  readonly EditIcon = Pencil;
  readonly MailIcon = Mail;
  readonly PhoneIcon = Phone;
  readonly WebIcon = Globe;
  readonly MapIcon = MapPin;
  readonly InvoiceIcon = FileText;
  readonly QuotationIcon = FilePlus2;
  readonly AlertIcon = TriangleAlert;
  readonly ChevronIcon = ChevronRight;

  readonly statusLabels = STATUS_LABELS;
  readonly statusBadge = STATUS_BADGE;
  readonly typeLabels = TYPE_LABELS;
  readonly invoiceStatusLabels = INVOICE_STATUS_LABELS as Record<string, string>;
  readonly invoiceStatusBadge = INVOICE_STATUS_BADGE;
  readonly quotationStatusLabels = QUOTATION_STATUS_LABELS as Record<string, string>;
  readonly quotationStatusBadge = QUOTATION_STATUS_BADGE;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly customer = signal<CustomerDetail | null>(null);
  readonly invoices = signal<InvoiceResponseDto[]>([]);
  readonly quotations = signal<QuotationResponseDto[]>([]);
  readonly documentsLoading = signal(false);

  // ===== Edición =====
  readonly editSidebar: SidebarConfig = { visible: false, position: 'right', size: 'full' };
  readonly editing = signal<ICustomer | null>(null);
  readonly formValid = signal(false);
  readonly saving = signal(false);
  private pendingDto: ICreateCustomerDto | null = null;

  // ===== Datos derivados =====
  readonly fullName = computed(() => {
    const c = this.customer();
    if (!c) return '';
    return c.fullName || `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.email;
  });
  readonly initials = computed(() => {
    const c = this.customer();
    if (!c) return '';
    return (`${c.firstName?.[0] || ''}${c.lastName?.[0] || ''}` || c.email?.[0] || '?').toUpperCase();
  });
  readonly addressLine = computed(() => {
    const c = this.customer();
    return c ? [c.address, c.city, c.region].filter(Boolean).join(', ') : '';
  });

  /** Facturas emitidas (sin borradores ni anuladas) */
  readonly billedInvoices = computed(() => this.invoices().filter(i => !['draft', 'cancelled'].includes(i.status)));
  readonly totalBilled = computed(() => this.billedInvoices().reduce((sum, i) => sum + (Number(i.total) || 0), 0));
  readonly pendingAmount = computed(() =>
    this.invoices().filter(i => ['sent', 'overdue'].includes(i.status)).reduce((sum, i) => sum + (Number(i.total) || 0), 0)
  );
  readonly overdueCount = computed(() => this.invoices().filter(i => i.status === 'overdue' || i.isOverdue).length);
  readonly draftCount = computed(() => this.invoices().filter(i => i.status === 'draft').length);
  readonly openQuotations = computed(() => this.quotations().filter(q => ['DRAFT', 'SENT'].includes(q.status)).length);
  readonly additionalEntries = computed(() =>
    Object.entries(this.customer()?.additionalInfo || {}).filter(([, v]) => v !== null && v !== undefined && v !== '' && !Array.isArray(v))
  );

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const id = params.get('id');
      if (id) this.load(id);
    });
  }

  load(id: string = this.customer()?.id || this.route.snapshot.paramMap.get('id') || ''): void {
    if (!id) return;
    this.loading.set(true);
    this.error.set(null);
    this.customersService.getCustomer(id).subscribe({
      next: response => {
        this.customer.set(response.data as CustomerDetail);
        this.loading.set(false);
        this.loadDocuments(id);
      },
      error: err => {
        this.loading.set(false);
        this.customer.set(null);
        this.error.set(err?.status === 404 ? 'El cliente no existe o fue eliminado.' : apiErrorMessage(err, 'No se pudo cargar el cliente.'));
      },
    });
  }

  /** Facturas y cotizaciones del cliente (más recientes primero) */
  private loadDocuments(customerId: string): void {
    this.documentsLoading.set(true);
    const byDateDesc = (a: { issueDate?: any; createdAt?: any }, b: { issueDate?: any; createdAt?: any }) =>
      toLocalDate(b.issueDate || b.createdAt).getTime() - toLocalDate(a.issueDate || a.createdAt).getTime();

    this.invoicesService.getInvoicesByCustomer(customerId).pipe(
      map(r => r.data || []),
      catchError(() => of([] as InvoiceResponseDto[])),
    ).subscribe(invoices => {
      this.invoices.set([...invoices].sort(byDateDesc));
      this.documentsLoading.set(false);
    });

    const companyId = this.customer()?.companyId || localStorage.getItem('tenant_id') || '';
    this.quotationsService.getQuotationsByCustomer(customerId, companyId).pipe(
      catchError(() => of([] as QuotationResponseDto[])),
    ).subscribe(quotations => this.quotations.set([...(quotations || [])].sort(byDateDesc)));
  }

  // ===== Navegación =====
  back(): void {
    this.router.navigate(['/customers']);
  }

  openInvoice(invoice: InvoiceResponseDto): void {
    this.router.navigate(['/invoices', invoice.id]);
  }

  openQuotation(quotation: QuotationResponseDto): void {
    this.router.navigate(['/quotations', quotation.id]);
  }

  /** Abre el formulario de factura/cotización con este cliente ya elegido */
  newInvoice(): void {
    this.router.navigate(['/invoices'], { queryParams: { new: '1', customerId: this.customer()?.id } });
  }

  newQuotation(): void {
    this.router.navigate(['/quotations'], { queryParams: { new: '1', customerId: this.customer()?.id } });
  }

  // ===== Edición =====
  edit(): void {
    const customer = this.customer();
    if (!customer) return;
    this.pendingDto = null;
    this.formValid.set(false);
    this.editing.set({ ...customer });
    this.editSidebar.visible = true;
  }

  closeEditor(): void {
    this.editSidebar.visible = false;
    this.editing.set(null);
    this.pendingDto = null;
  }

  onCustomerChange(event: DataChangeEvent<ICreateCustomerDto>): void {
    this.pendingDto = event.data;
    this.formValid.set(event.isValid);
  }

  save(): void {
    const id = this.customer()?.id;
    if (!id || !this.pendingDto || !this.formValid() || this.saving()) return;
    this.saving.set(true);
    // El RUT y la empresa no se cambian al editar
    const { rut, companyId, ...changes } = this.pendingDto;
    this.customersService.updateCustomer(id, changes).subscribe({
      next: () => {
        this.saving.set(false);
        this.closeEditor();
        this.messageService.add({ severity: 'success', summary: 'Cliente actualizado', detail: 'Los cambios se guardaron.' });
        this.load(id);
      },
      error: err => {
        this.saving.set(false);
        this.messageService.add({ severity: 'error', summary: 'No se pudo guardar', detail: apiErrorMessage(err, 'Error al guardar el cliente') });
      },
    });
  }

  // ===== Formato =====
  formatCurrency(value: number | null | undefined): string {
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(value) || 0);
  }

  formatDate(value: string | Date | null | undefined): string {
    const date = toLocalDate(value as any);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  }

  infoLabel(key: string): string {
    const labels: Record<string, string> = { notes: 'Notas' };
    return labels[key] || key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
  }
}
