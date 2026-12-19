import { Component, EventEmitter, Input, OnDestroy, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AutoCompleteCompleteEvent, AutoCompleteModule, AutoCompleteSelectEvent } from 'primeng/autocomplete';
import { Subscription } from 'rxjs';
import { ProductsService } from '../../../services/products/products.service';
import { ProductSummary } from '../../../interfaces/product.interfaces';

/**
 * Selector de producto con búsqueda incremental contra el backend
 * (GET /products/search/summary). Al abrir el desplegable sin texto
 * muestra los primeros productos ordenados por nombre.
 *
 * Uso: <app-product-picker [(value)]="product" />
 */
@Component({
  selector: 'app-product-picker',
  standalone: true,
  imports: [CommonModule, FormsModule, AutoCompleteModule],
  template: `
    <p-autoComplete
      [(ngModel)]="value"
      [suggestions]="suggestions"
      (completeMethod)="search($event)"
      (onSelect)="select($event)"
      (onClear)="clear()"
      optionLabel="name"
      [dropdown]="true"
      [forceSelection]="true"
      [showClear]="!!value && !disabled"
      [delay]="250"
      [disabled]="disabled"
      [placeholder]="placeholder"
      [showEmptyMessage]="true"
      [emptyMessage]="loading ? 'Buscando…' : 'No se encontraron productos'"
      appendTo="body"
      styleClass="w-100 product-picker"
      inputStyleClass="w-100">
      <ng-template let-product pTemplate="item">
        <div class="picker-option">
          <div class="picker-option-main">
            <span class="picker-option-name">{{ product.name }}</span>
            <span class="picker-option-sku">{{ product.sku }}</span>
          </div>
          <span class="picker-option-stock" [class.zero]="!product.stock">
            {{ product.stock ?? 0 | number }} u.
          </span>
        </div>
      </ng-template>
    </p-autoComplete>
  `
})
export class ProductPickerComponent implements OnDestroy {
  @Input() value: ProductSummary | null = null;
  @Input() placeholder = 'Busca por nombre, SKU o código de barras…';
  @Input() disabled = false;
  @Output() valueChange = new EventEmitter<ProductSummary | null>();

  suggestions: ProductSummary[] = [];
  loading = false;

  private request?: Subscription;

  constructor(private productsService: ProductsService) {}

  search(event: AutoCompleteCompleteEvent): void {
    const query = (event.query || '').trim();
    this.loading = true;
    this.request?.unsubscribe();

    const source$ = query
      ? this.productsService.searchProductsSummary(query)
      : this.productsService.getProductOptions(25);

    this.request = source$.subscribe({
      next: products => {
        this.suggestions = products;
        this.loading = false;
      },
      error: () => {
        this.suggestions = [];
        this.loading = false;
      }
    });
  }

  select(event: AutoCompleteSelectEvent): void {
    this.value = event.value as ProductSummary;
    this.valueChange.emit(this.value);
  }

  clear(): void {
    this.value = null;
    this.valueChange.emit(null);
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }
}
