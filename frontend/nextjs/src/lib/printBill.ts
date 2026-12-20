import { Ticket, wrap } from "./escpos";
import { esc, printHtmlInFrame, stamp } from "./printKot";
import { getPrinterPrefs, sendToAgent, sendToPrinter, sendToRawBt } from "./thermalPrinter";

export type BillLine = { name: string; qty: number; unitPrice: number; lineTotal: number };

export type BillInput = {
  outletName?: string;
  orderRef: string;
  table?: string | null;
  orderType: string;
  lines: BillLine[];
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  /** e.g. "PAID" once settled; anything else prints "Payment pending" */
  status?: string;
};

const money = (n: number) => Number(n).toFixed(2);

export function buildBillTicket(b: BillInput, cols: 32 | 48): Uint8Array {
  const t = new Ticket(cols);
  t.align("center").bold(true).size(1, 2);
  wrap(b.outletName || "Bill", cols).forEach((p) => t.line(p));
  t.size(1, 1).bold(false);
  t.line("TAX INVOICE / BILL");
  t.align("left").divider("=");
  t.line(`Order #${b.orderRef}`);
  t.line(stamp());
  wrap(b.table ? `${b.orderType} - Table ${b.table}` : b.orderType, cols).forEach((p) => t.line(p));
  t.divider();
  for (const l of b.lines) {
    wrap(l.name, cols).forEach((p) => t.line(p));
    t.row(`  ${l.qty} x ${money(l.unitPrice)}`, money(l.lineTotal));
  }
  t.divider();
  t.row("Subtotal", money(b.subtotal));
  if (b.tax > 0) t.row("Tax", money(b.tax));
  if (b.discount > 0) t.row("Discount", `-${money(b.discount)}`);
  t.divider("=");
  t.bold(true).size(1, 2).row("TOTAL", `Rs ${money(b.total)}`).size(1, 1).bold(false);
  t.divider("=");
  t.align("center").line(b.status === "PAID" ? "PAID - Thank you!" : "Payment pending").line("Thank you, visit again!");
  t.cut();
  return t.build();
}

function billHtml(b: BillInput): string {
  const rows = b.lines
    .map((l) => `<tr><td>${esc(l.name)}<div class="n">${l.qty} × ${money(l.unitPrice)}</div></td><td class="r">${money(l.lineTotal)}</td></tr>`)
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Bill ${esc(b.orderRef)}</title><style>
    @page { margin: 4mm; }
    body { font: 13px/1.35 ui-monospace, Menlo, monospace; width: 72mm; margin: 0 auto; color: #000; }
    h1 { font-size: 17px; text-align: center; margin: 0 0 2px; } .c { text-align: center; }
    .m { display: flex; justify-content: space-between; } hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; } td { padding: 2px 0; vertical-align: top; } .r { text-align: right; } .n { font-size: 12px; }
    .t { font-size: 16px; font-weight: 700; }
  </style></head><body>
    <h1>${esc(b.outletName || "Bill")}</h1><div class="c">TAX INVOICE / BILL</div><hr>
    <div class="m"><span>Order #${esc(b.orderRef)}</span><span>${esc(stamp())}</span></div>
    <div>${esc(b.orderType)}${b.table ? ` · Table ${esc(b.table)}` : ""}</div><hr>
    <table>${rows}</table><hr>
    <div class="m"><span>Subtotal</span><span>${money(b.subtotal)}</span></div>
    ${b.tax > 0 ? `<div class="m"><span>Tax</span><span>${money(b.tax)}</span></div>` : ""}
    ${b.discount > 0 ? `<div class="m"><span>Discount</span><span>-${money(b.discount)}</span></div>` : ""}
    <hr><div class="m t"><span>TOTAL</span><span>₹${money(b.total)}</span></div><hr>
    <div class="c">${b.status === "PAID" ? "PAID - Thank you!" : "Payment pending"}<br>Thank you, visit again!</div>
  </body></html>`;
}

/** Prints a customer bill on the printer chosen in Printer settings. Throws a readable error if it can't be reached. */
export async function printBill(b: BillInput): Promise<void> {
  if (typeof document === "undefined" || b.lines.length === 0) return;
  const prefs = getPrinterPrefs();
  if (prefs.mode === "agent") await sendToAgent(buildBillTicket(b, prefs.cols), prefs.agentUrl);
  else if (prefs.mode === "rawbt") sendToRawBt(buildBillTicket(b, prefs.cols));
  else if (prefs.mode === "thermal") await sendToPrinter(buildBillTicket(b, prefs.cols));
  else printHtmlInFrame(billHtml(b));
}
