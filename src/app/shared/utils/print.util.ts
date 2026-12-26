/**
 * Imprime un fragmento de HTML (comprobante, resumen de caja) sin abrir ventanas emergentes:
 * lo carga en un iframe oculto, lanza la impresión y lo retira.
 */
export function printHtml(bodyHtml: string, title = 'Comprobante'): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);

  const doc = frame.contentWindow?.document;
  if (!doc || !frame.contentWindow) {
    frame.remove();
    return;
  }

  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>
  @page { margin: 6mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Courier New", ui-monospace, monospace; font-size: 12px; color: #000; width: 72mm; }
  h1 { font-size: 15px; text-align: center; margin: 0 0 2px; }
  h2 { font-size: 12px; text-align: center; margin: 0 0 6px; font-weight: normal; }
  .center { text-align: center; }
  .muted { color: #444; }
  hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 1px 0; vertical-align: top; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  .row { display: flex; justify-content: space-between; gap: 8px; }
  .total { font-size: 14px; font-weight: bold; }
  .small { font-size: 10px; }
</style></head><body>${bodyHtml}</body></html>`);
  doc.close();

  const cleanup = () => setTimeout(() => frame.remove(), 500);
  frame.contentWindow.onafterprint = cleanup;
  // Sin evento de fin de impresión (algunos navegadores), se retira igual
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(cleanup, 60000);
  }, 150);
}
