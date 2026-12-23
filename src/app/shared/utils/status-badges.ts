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

export const PURCHASE_ORDER_STATUS_BADGE: Record<string, BadgeClass> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'warning',
  APPROVED: 'primary',
  SENT_TO_SUPPLIER: 'info',
  PARTIALLY_RECEIVED: 'warning',
  RECEIVED: 'success',
  CANCELLED: 'neutral',
};

export const PROJECT_STATUS_BADGE: Record<string, BadgeClass> = {
  pending: 'neutral',
  in_progress: 'info',
  on_hold: 'warning',
  completed: 'success',
  billed: 'primary',
  cancelled: 'neutral',
};

export const TASK_STATUS_BADGE: Record<string, BadgeClass> = {
  todo: 'neutral',
  in_progress: 'info',
  done: 'success',
  blocked: 'danger',
};

export const TASK_PRIORITY_BADGE: Record<string, BadgeClass> = {
  low: 'neutral',
  medium: 'info',
  high: 'warning',
  urgent: 'danger',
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
