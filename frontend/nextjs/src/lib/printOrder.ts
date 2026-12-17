import type { OrderResponse } from "./api/clientAdmin";
import { printBill } from "./printBill";
import { printKot } from "./printKot";

export const ORDER_TYPE_LABEL: Record<string, string> = { DINE_IN: "Dine in", TAKEAWAY: "Takeaway", DELIVERY: "Delivery" };

const activeItems = (o: OrderResponse) => (o.items ?? []).filter((i) => i.status !== "CANCELLED");
const ref = (o: OrderResponse) => o.id.slice(-4).toUpperCase();

/** Prints the kitchen ticket for every active line on the order. */
export function printKotForOrder(o: OrderResponse, opts: { outletName?: string; reprint?: boolean } = {}) {
  return printKot({
    outletName: opts.outletName ?? o.outletName,
    orderRef: ref(o),
    table: o.tableName,
    orderType: ORDER_TYPE_LABEL[o.orderType] ?? o.orderType,
    lines: activeItems(o).map((i) => ({ name: i.itemName, qty: Number(i.qty) })),
    notes: o.notes,
    reprint: opts.reprint,
  });
}

/** Prints the customer bill for the order as it currently stands. */
export function printBillForOrder(o: OrderResponse, opts: { outletName?: string } = {}) {
  return printBill({
    outletName: opts.outletName ?? o.outletName,
    orderRef: ref(o),
    table: o.tableName,
    orderType: ORDER_TYPE_LABEL[o.orderType] ?? o.orderType,
    lines: activeItems(o).map((i) => ({ name: i.itemName, qty: Number(i.qty), unitPrice: Number(i.unitPrice), lineTotal: Number(i.lineTotal) })),
    subtotal: Number(o.subtotal),
    tax: Number(o.taxTotal),
    discount: Number(o.discountTotal),
    total: Number(o.grandTotal),
    status: o.status,
  });
}
