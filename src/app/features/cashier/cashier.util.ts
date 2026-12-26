import {
  POSPaymentMethod,
  POSSaleResponseDto,
  POSSessionResponseDto,
} from '../../interfaces/pos.interfaces';
import { escapeHtml } from '../../shared/utils/status-badges';

const CLP = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });

/** $12.990 */
export function clp(value: number | string | null | undefined): string {
  return CLP.format(Math.round(Number(value) || 0));
}

/** Billetes y monedas de curso legal en Chile (de mayor a menor) */
export const DENOMINATIONS: { value: number; kind: 'bill' | 'coin' }[] = [
  { value: 20000, kind: 'bill' },
  { value: 10000, kind: 'bill' },
  { value: 5000, kind: 'bill' },
  { value: 2000, kind: 'bill' },
  { value: 1000, kind: 'bill' },
  { value: 500, kind: 'coin' },
  { value: 100, kind: 'coin' },
  { value: 50, kind: 'coin' },
  { value: 10, kind: 'coin' },
];

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  [POSPaymentMethod.CASH]: 'Efectivo',
  [POSPaymentMethod.CARD]: 'Tarjeta',
  [POSPaymentMethod.TRANSFER]: 'Transferencia',
  [POSPaymentMethod.MULTIPLE]: 'Pago mixto',
  [POSPaymentMethod.OTHER]: 'Otro',
};

/** "3 × $20.000 + 2 × $5.000" para dejar el arqueo escrito en las notas del cierre */
export function describeCount(counts: Record<number, number>): string {
  return DENOMINATIONS
    .filter(d => (counts[d.value] || 0) > 0)
    .map(d => `${counts[d.value]} × ${clp(d.value)}`)
    .join(' + ');
}

function dateTime(value: Date | string | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  return isNaN(date.getTime())
    ? ''
    : date.toLocaleString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Comprobante de una venta (ticket de 80 mm) */
export function buildReceiptHtml(sale: POSSaleResponseDto, company: string, terminalName: string): string {
  const lines = sale.items
    .map(item => {
      const qty = Number(item.quantity);
      return `<tr><td colspan="2">${escapeHtml(item.description)}</td></tr>` +
        `<tr><td class="muted">${qty} × ${clp(item.unitPrice)}${Number(item.discount) > 0 ? ` (−${clp(item.discount)})` : ''}</td>` +
        `<td class="num">${clp(Number(item.lineTotal))}</td></tr>`;
    })
    .join('');

  const details = sale.paymentDetails;
  const mixed = sale.paymentMethod === POSPaymentMethod.MULTIPLE && details
    ? [
        details.cash ? `<div class="row"><span>Efectivo</span><span>${clp(details.cash)}</span></div>` : '',
        details.card ? `<div class="row"><span>Tarjeta</span><span>${clp(details.card)}</span></div>` : '',
        details.transfer ? `<div class="row"><span>Transferencia</span><span>${clp(details.transfer)}</span></div>` : '',
        details.other ? `<div class="row"><span>Otro</span><span>${clp(details.other)}</span></div>` : '',
      ].join('')
    : '';

  return `
    <h1>${escapeHtml(company || 'Ticket de venta')}</h1>
    <h2>${escapeHtml(terminalName)}</h2>
    <div class="row"><span>Venta</span><span>${escapeHtml(sale.saleNumber)}</span></div>
    <div class="row"><span>Fecha</span><span>${escapeHtml(dateTime(sale.completedAt || sale.saleDate))}</span></div>
    ${sale.cashierName ? `<div class="row"><span>Cajero</span><span>${escapeHtml(sale.cashierName)}</span></div>` : ''}
    ${sale.customerData?.name ? `<div class="row"><span>Cliente</span><span>${escapeHtml(sale.customerData.name)}</span></div>` : ''}
    <hr>
    <table>${lines}</table>
    <hr>
    <div class="row"><span>Neto</span><span>${clp(sale.subtotal)}</span></div>
    <div class="row"><span>IVA 19%</span><span>${clp(sale.taxTotal)}</span></div>
    <div class="row total"><span>TOTAL</span><span>${clp(sale.total)}</span></div>
    <hr>
    <div class="row"><span>Pago</span><span>${escapeHtml(PAYMENT_METHOD_LABELS[sale.paymentMethod] || sale.paymentMethod)}</span></div>
    ${mixed}
    <div class="row"><span>Recibido</span><span>${clp(sale.amountReceived)}</span></div>
    ${Number(sale.changeGiven) > 0 ? `<div class="row"><span>Vuelto</span><span>${clp(sale.changeGiven)}</span></div>` : ''}
    <hr>
    <div class="center small muted">Ticket de venta · sin validez tributaria<br>¡Gracias por su compra!</div>`;
}

/** Resumen de la caja (cuadratura): lo que se imprime al cerrar o al pedir el arqueo */
export function buildSessionReportHtml(
  session: POSSessionResponseDto,
  company: string,
  extras?: { counted?: number; difference?: number; countDetail?: string; closed?: boolean }
): string {
  const withdrawals = (session.cashWithdrawals || []).reduce((sum, m) => sum + Number(m.amount), 0);
  const deposits = (session.cashDeposits || []).reduce((sum, m) => sum + Number(m.amount), 0);
  const counted = extras?.counted ?? session.actualClosingCash;
  const difference = extras?.difference ?? (session.actualClosingCash !== undefined && session.actualClosingCash !== null ? Number(session.cashDiscrepancy) : undefined);

  const movement = (list: { amount: number; reason: string }[] | undefined, sign: string) =>
    (list || []).map(m => `<div class="row small muted"><span>${sign} ${escapeHtml(m.reason)}</span><span>${clp(m.amount)}</span></div>`).join('');

  const diffLabel = difference === undefined || difference === null
    ? ''
    : Math.abs(difference) < 1 ? 'Caja cuadrada' : difference > 0 ? `Sobrante ${clp(difference)}` : `Faltante ${clp(-difference)}`;

  return `
    <h1>${escapeHtml(company || 'Cuadratura de caja')}</h1>
    <h2>${extras?.closed === false ? 'Arqueo de caja' : 'Cierre de caja'} · ${escapeHtml(session.posTerminalName)}</h2>
    <div class="row"><span>Sesión</span><span>${escapeHtml(session.sessionNumber)}</span></div>
    <div class="row"><span>Cajero</span><span>${escapeHtml(session.openedByName)}</span></div>
    <div class="row"><span>Apertura</span><span>${escapeHtml(dateTime(session.openedAt))}</span></div>
    ${session.closedAt ? `<div class="row"><span>Cierre</span><span>${escapeHtml(dateTime(session.closedAt))}</span></div>` : ''}
    <hr>
    <div class="row"><span>Ventas (${session.transactionCount})</span><span>${clp(session.totalSales)}</span></div>
    <div class="row"><span>· Efectivo</span><span>${clp(session.totalCashSales)}</span></div>
    <div class="row"><span>· Tarjeta</span><span>${clp(session.totalCardSales)}</span></div>
    <div class="row"><span>· Transferencia</span><span>${clp(session.totalTransferSales)}</span></div>
    <div class="row"><span>· Otros</span><span>${clp(session.totalOtherSales)}</span></div>
    <div class="row small muted"><span>Anuladas ${session.cancelledSalesCount} · Devoluciones ${session.refundCount}</span><span></span></div>
    <hr>
    <div class="row"><span>Efectivo inicial</span><span>${clp(session.openingCash)}</span></div>
    <div class="row"><span>+ Ventas en efectivo</span><span>${clp(session.totalCashSales)}</span></div>
    <div class="row"><span>+ Ingresos</span><span>${clp(deposits)}</span></div>
    ${movement(session.cashDeposits, '+')}
    <div class="row"><span>− Retiros</span><span>${clp(withdrawals)}</span></div>
    ${movement(session.cashWithdrawals, '−')}
    <div class="row total"><span>Esperado en caja</span><span>${clp(session.expectedClosingCash)}</span></div>
    ${counted !== undefined && counted !== null ? `<div class="row total"><span>Contado</span><span>${clp(counted)}</span></div>` : ''}
    ${diffLabel ? `<div class="row total"><span>Resultado</span><span>${escapeHtml(diffLabel)}</span></div>` : ''}
    ${extras?.countDetail ? `<div class="small muted">Conteo: ${escapeHtml(extras.countDetail)}</div>` : ''}
    ${session.closingNotes ? `<hr><div class="small">Notas: ${escapeHtml(session.closingNotes)}</div>` : ''}
    <hr>
    <div class="center small muted">Firma cajero: ______________________</div>`;
}

/** Suma de un conteo { valor del billete o moneda: cantidad } */
export function countTotal(counts: Record<number, number>): number {
  return DENOMINATIONS.reduce((sum, d) => sum + d.value * (Number(counts[d.value]) || 0), 0);
}

/** Dónde se respalda la venta en curso y las ventas en espera de una sesión de caja */
export function cartStorageKey(sessionId: string): string {
  return `caja.cart.${sessionId}`;
}
