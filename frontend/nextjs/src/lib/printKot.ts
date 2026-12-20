import { Ticket, wrap } from "./escpos";
import { getPrinterPrefs, sendToAgent, sendToPrinter, sendToRawBt } from "./thermalPrinter";

export type KotLine = { name: string; qty: number; note?: string | null };

export type KotInput = {
  outletName?: string;
  orderRef: string;
  table?: string | null;
  orderType: string;
  lines: KotLine[];
  notes?: string | null;
  /** true when this is a second print of the same ticket */
  reprint?: boolean;
};

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
export const stamp = () => new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

export function buildKotTicket(opts: KotInput, cols: 32 | 48): Uint8Array {
  const t = new Ticket(cols);
  t.align("center").bold(true).size(2, 2).line(opts.reprint ? "KOT (REPRINT)" : "KOT").size(1, 1).bold(false);
  if (opts.outletName) wrap(opts.outletName, cols).forEach((p) => t.line(p));
  t.align("left").divider("=");
  t.bold(true).size(1, 2);
  wrap(opts.table ? `${opts.orderType} - Table ${opts.table}` : opts.orderType, cols).forEach((p) => t.line(p));
  t.size(1, 1).bold(false);
  t.line(`#${opts.orderRef}`);
  t.line(stamp());
  t.divider();
  for (const l of opts.lines) {
    const head = `${l.qty} x `;
    const parts = wrap(l.name, cols - head.length);
    t.bold(true).size(1, 2);
    parts.forEach((p, i) => t.line((i === 0 ? head : " ".repeat(head.length)) + p));
    t.size(1, 1).bold(false);
    if (l.note) wrap(l.note, cols - 4).forEach((p) => t.line("    " + p));
  }
  if (opts.notes) {
    t.divider();
    wrap(`Note: ${opts.notes}`, cols).forEach((p) => t.line(p));
  }
  t.divider("=").cut();
  return t.build();
}

/** Browser print dialog fallback (for printers that have an OS driver). Fits 80mm paper. */
function printViaBrowser(opts: KotInput) {
  if (opts.lines.length === 0) return;
  const rows = opts.lines
    .map((l) => `<tr><td class="q">${l.qty} ×</td><td>${esc(l.name)}${l.note ? `<div class="n">${esc(l.note)}</div>` : ""}</td></tr>`)
    .join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>KOT ${esc(opts.orderRef)}</title><style>
    @page { margin: 4mm; }
    body { font: 14px/1.35 ui-monospace, Menlo, monospace; width: 72mm; margin: 0 auto; color: #000; }
    h1 { font-size: 18px; text-align: center; margin: 0 0 2px; }
    .c { text-align: center; } .m { display: flex; justify-content: space-between; font-size: 13px; }
    hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; } td { padding: 3px 0; vertical-align: top; font-size: 15px; font-weight: 700; }
    td.q { width: 14mm; white-space: nowrap; } .n { font-weight: 400; font-size: 12px; }
  </style></head><body>
    <h1>KOT${opts.reprint ? " (REPRINT)" : ""}</h1>${opts.outletName ? `<div class="c">${esc(opts.outletName)}</div>` : ""}
    <hr><div class="m"><b>${esc(opts.orderType)}${opts.table ? ` · Table ${esc(opts.table)}` : ""}</b><span>#${esc(opts.orderRef)}</span></div>
    <div class="m"><span>${esc(stamp())}</span></div><hr>
    <table>${rows}</table>
    ${opts.notes ? `<hr><div>Note: ${esc(opts.notes)}</div>` : ""}
  </body></html>`;

  printHtmlInFrame(html);
}

/** Opens the OS print dialog for a small HTML receipt/ticket in a hidden iframe. */
export function printHtmlInFrame(html: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(frame);
  const w = frame.contentWindow!;
  w.document.open();
  w.document.write(html);
  w.document.close();
  setTimeout(() => {
    w.focus();
    w.print();
    setTimeout(() => frame.remove(), 1500);
  }, 150);
}

/** Prints a KOT with the printer chosen in Printer settings. Throws a readable error if the thermal printer can't be reached. */
export async function printKot(opts: KotInput): Promise<void> {
  if (typeof document === "undefined" || opts.lines.length === 0) return;
  const prefs = getPrinterPrefs();
  if (prefs.mode === "agent") {
    await sendToAgent(buildKotTicket(opts, prefs.cols), prefs.agentUrl);
  } else if (prefs.mode === "rawbt") {
    sendToRawBt(buildKotTicket(opts, prefs.cols));
  } else if (prefs.mode === "thermal") {
    await sendToPrinter(buildKotTicket(opts, prefs.cols));
  } else {
    printViaBrowser(opts);
  }
}
