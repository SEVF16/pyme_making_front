/**
 * Clase de badge (.badge.success / .warning / .danger / .info / .primary / .neutral)
 * por estado de documento. Una sola fuente para listados y fichas de Ventas.
 * El estado siempre se muestra con su etiqueta, nunca solo con color.
 */
export type BadgeClass = 'success' | 'warning' | 'danger' | 'info' | 'primary' | 'neutral';

export const INVOICE_STATUS_BADGE: Record<string, BadgeClass> = {
  draft: 'neutral',
  sent: 'info',
  paid: 'success',
  overdue: 'danger',
  cancelled: 'neutral',
  refunded: 'warning',
};

export const QUOTATION_STATUS_BADGE: Record<string, BadgeClass> = {
  DRAFT: 'neutral',
  SENT: 'info',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  CONVERTED: 'primary',
  EXPIRED: 'warning',
  CANCELLED: 'neutral',
};

export const PAYMENT_STATUS_BADGE: Record<string, BadgeClass> = {
  PENDING: 'warning',
  PROCESSING: 'info',
  COMPLETED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
  REFUNDED: 'neutral',
};

export const TICKET_STATUS_BADGE: Record<string, BadgeClass> = {
  DRAFT: 'neutral',
  ISSUED: 'success',
  CANCELLED: 'neutral',
};

/** Escapa texto que se inserta en HTML de celdas (customRender usa innerHTML) */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
}

/** Badge en HTML para columnas de app-custom-data-table (se renderiza con innerHTML) */
export function statusBadgeHtml(label: string, badge: BadgeClass | string = 'neutral'): string {
  return `<span class="badge with-dot ${badge}">${escapeHtml(label)}</span>`;
}
