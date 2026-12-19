// chart.utils.ts
// Utilidades para los gráficos HTML/CSS del ERP (barras de una serie).

export interface ChartBar {
  key: string;
  label: string;
  fullLabel: string;
  value: number;
  count: number;
  /** Altura relativa al máximo del eje (0-100) */
  height: number;
}

export interface ChartTick {
  value: number;
  label: string;
  pct: number;
}

export interface DailyPoint {
  date: string;
  value: number;
  count: number;
}

const numCompact = new Intl.NumberFormat('es-CL', { notation: 'compact', maximumFractionDigits: 1 });

/** Redondea el máximo del eje a un valor "limpio" (1, 2, 2.5, 5 × 10^n) */
export function niceAxisMax(value: number): number {
  if (value <= 0) return 0;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const step = [1, 2, 2.5, 5, 10].find(s => s * exp >= value) ?? 10;
  return step * exp;
}

/** Fecha 'YYYY-MM-DD' interpretada en hora local (evita el desfase UTC) */
export function parseLocalDate(date: string): Date {
  const [y, m, d] = (date || '').slice(0, 10).split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : new Date(date);
}

/**
 * Convierte puntos diarios en barras. Si hay más de ~6 semanas de datos,
 * agrupa por mes para que las barras sigan siendo legibles.
 */
export function buildBars(points: DailyPoint[]): ChartBar[] {
  if (!points.length) return [];

  let bars: Omit<ChartBar, 'height'>[];

  if (points.length > 45) {
    const byMonth = new Map<string, { value: number; count: number; date: Date }>();
    points.forEach(p => {
      const d = parseLocalDate(p.date);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const acc = byMonth.get(key) ?? { value: 0, count: 0, date: d };
      acc.value += p.value;
      acc.count += p.count;
      byMonth.set(key, acc);
    });
    bars = [...byMonth.entries()].map(([key, v]) => ({
      key,
      label: v.date.toLocaleDateString('es-CL', { month: 'short' }),
      fullLabel: v.date.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' }),
      value: v.value,
      count: v.count,
    }));
  } else {
    bars = points.map(p => {
      const d = parseLocalDate(p.date);
      return {
        key: p.date,
        label: d.toLocaleDateString('es-CL', { day: 'numeric', month: points.length > 14 ? undefined : 'short' }),
        fullLabel: d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }),
        value: p.value,
        count: p.count,
      };
    });
  }

  const max = niceAxisMax(Math.max(...bars.map(b => b.value), 0));
  return bars.map(b => ({ ...b, height: max > 0 ? (b.value / max) * 100 : 0 }));
}

/** Ticks del eje Y: 0, mitad y máximo redondeado (formato compacto en pesos) */
export function buildTicks(bars: ChartBar[]): ChartTick[] {
  const max = niceAxisMax(Math.max(...bars.map(b => b.value), 0));
  if (!max) return [];
  return [max, max / 2, 0].map(v => ({
    value: v,
    label: v === 0 ? '0' : '$' + numCompact.format(v),
    pct: (v / max) * 100,
  }));
}

/** Índice de la barra más alta (para la única etiqueta directa) */
export function maxBarIndex(bars: ChartBar[]): number {
  let idx = -1;
  let best = 0;
  bars.forEach((b, i) => {
    if (b.value > best) {
      best = b.value;
      idx = i;
    }
  });
  return idx;
}

/** Cada cuántas barras mostrar etiqueta en el eje X */
export function axisLabelStep(count: number): number {
  return count > 20 ? Math.ceil(count / 10) : 1;
}

/** Descarga un CSV (separador ';' y BOM para que Excel en español lo abra bien) */
export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const escape = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const content = [headers, ...rows].map(r => r.map(escape).join(';')).join('\r\n');
  const blob = new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
