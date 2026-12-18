/**
 * Applies a queued POS action to a local copy of the order so the UI keeps working offline.
 * These rules are deliberately permissive: the server is the authority and re-validates every
 * action when it is replayed. Anything the server rejects surfaces in the "needs attention" list.
 */
import { findMenuItem, findOrder, findTableName, jwtClaims, orderTypePrice, overlayAll } from "./store";
import type { OrderItemLocal, OrderLocal, OutboxOp } from "./types";

export const ACTIVE_STATUSES = ["OPEN", "KOT_SENT", "SERVED", "BILLED"];

const BASE = "/api/v1/pos/orders";

export type Route = {
  kind: OutboxOp["kind"];
  orderId: string | null; // null for create (id is generated client-side)
  itemId?: string;
  status?: string;
};

export function matchRoute(method: string, pathname: string): Route | null {
  if (!pathname.startsWith(BASE)) return null;
  const rest = pathname.slice(BASE.length).split("/").filter(Boolean).map(decodeURIComponent);
  const m = method.toUpperCase();
  if (rest.length === 0) return m === "POST" ? { kind: "create", orderId: null } : null;
  const orderId = rest[0];
  if (rest.length === 2 && m === "POST") {
    if (rest[1] === "items") return { kind: "addItem", orderId };
    if (rest[1] === "serve") return { kind: "serve", orderId };
    if (rest[1] === "bill") return { kind: "bill", orderId };
    if (rest[1] === "payments") return { kind: "pay", orderId };
  }
  if (rest.length === 3 && m === "DELETE" && rest[1] === "items") return { kind: "cancelItem", orderId, itemId: rest[2] };
  if (rest.length === 3 && m === "POST" && rest[1] === "status") return { kind: "status", orderId, status: rest[2].toUpperCase() };
  if (rest.length === 5 && m === "PATCH" && rest[1] === "items" && rest[3] === "status") {
    return { kind: "itemStatus", orderId, itemId: rest[2], status: rest[4].toUpperCase() };
  }
  return null;
}

const money = (n: number) => Math.round(n * 100) / 100;

function recompute(o: OrderLocal) {
  o.subtotal = money(o.items.filter((i) => i.status !== "CANCELLED").reduce((s, i) => s + i.lineTotal, 0));
  if (o.discountTotal > o.subtotal) o.discountTotal = o.subtotal;
  o.grandTotal = money(o.subtotal + (o.taxTotal ?? 0) - (o.discountTotal ?? 0));
}

export type LocalResult =
  | { ok: true; order: OrderLocal; response: unknown; expectStatuses?: string[]; expectItem?: { id: string; status: string } }
  | { ok: false; status: number; message: string };

const fail = (message: string, status = 400): LocalResult => ({ ok: false, status, message });

export async function applyLocal(route: Route, body: any, query: URLSearchParams): Promise<LocalResult> {
  const now = new Date().toISOString();

  if (route.kind === "create") {
    const claims = jwtClaims();
    const outletId = query.get("outletId") || claims.outletId || "";
    const tableId: string | null = body?.tableId ? String(body.tableId) : null;
    if (tableId) {
      const running = [...(await overlayAll())].some((o) => o.tableId === tableId && ACTIVE_STATUSES.includes(o.status));
      if (running) return fail("Table already has a running order");
    }
    const order: OrderLocal = {
      id: body.id,
      outletId,
      deviceId: claims.deviceId ?? "",
      shiftId: claims.shiftId ?? "",
      employeeId: claims.sub ?? "",
      tableId,
      tableName: tableId ? await findTableName(tableId) : null,
      orderType: String(body?.orderType ?? "DINE_IN"),
      status: "OPEN",
      subtotal: 0,
      taxTotal: 0,
      discountTotal: 0,
      grandTotal: 0,
      notes: body?.notes ?? null,
      createdAt: now,
      items: [],
      _pending: true,
    };
    return { ok: true, order, response: order };
  }

  const existing = await findOrder(route.orderId!);
  if (!existing) return fail("This order is not available offline. Reconnect to open it.", 404);
  const order: OrderLocal = JSON.parse(JSON.stringify(existing));
  order._pending = true;
  const locked = order.status === "PAID" || order.status === "CANCELLED";

  switch (route.kind) {
    case "addItem": {
      if (locked) return fail("Order is no longer editable");
      const qty = Number(body?.qty);
      if (!(qty > 0)) return fail("Quantity must be greater than zero");
      const mi = await findMenuItem(String(body?.itemId));
      if (!mi) return fail("This menu item is not available offline yet. Reconnect once to load the menu.");
      if (mi.status && mi.status !== "ACTIVE") return fail(`${mi.name} is not available`);
      const override = await orderTypePrice(mi.id, order.orderType);
      if (override && !override.available) return fail(`${mi.name} is not available for ${order.orderType}`);
      const unitPrice = Number(override?.price ?? mi.basePrice ?? 0);
      const item: OrderItemLocal = {
        id: body.id,
        itemId: mi.id,
        itemName: mi.name,
        qty,
        unitPrice,
        lineTotal: money(qty * unitPrice),
        status: "OPEN",
      };
      order.items.push(item);
      order.discountTotal = 0; // server clears any discount when items change
      recompute(order);
      return { ok: true, order, response: order };
    }
    case "cancelItem": {
      if (locked) return fail("Order is no longer editable");
      const item = order.items.find((i) => i.id === route.itemId);
      if (!item) return fail("Item not found on this order", 404);
      if (item.status !== "OPEN") return fail(`Item is in ${item.status} state`);
      item.status = "CANCELLED";
      order.discountTotal = 0;
      recompute(order);
      return { ok: true, order, response: order, expectItem: { id: item.id, status: "CANCELLED" } };
    }
    case "serve": {
      if (order.status !== "KOT_SENT") return fail("Order must be in KOT_SENT state first");
      order.status = "SERVED";
      return { ok: true, order, response: order, expectStatuses: ["SERVED", "BILLED", "PAID"] };
    }
    case "bill": {
      if (!["OPEN", "KOT_SENT", "SERVED"].includes(order.status)) return fail(`Order cannot be billed from ${order.status}`);
      recompute(order);
      order.status = "BILLED";
      return { ok: true, order, response: order, expectStatuses: ["BILLED", "PAID"] };
    }
    case "status": {
      const target = route.status!;
      if (!["KOT_SENT", "SERVED", "CANCELLED"].includes(target)) return fail(`Status ${target} cannot be set offline`);
      order.status = target;
      const later: Record<string, string[]> = {
        KOT_SENT: ["KOT_SENT", "SERVED", "BILLED", "PAID"],
        SERVED: ["SERVED", "BILLED", "PAID"],
        CANCELLED: ["CANCELLED"],
      };
      return { ok: true, order, response: order, expectStatuses: later[target] };
    }
    case "itemStatus": {
      const item = order.items.find((i) => i.id === route.itemId);
      if (!item) return fail("Item not found on this order", 404);
      item.status = route.status!;
      const live = order.items.filter((i) => i.status !== "CANCELLED");
      if (live.length > 0 && live.every((i) => i.status === "SERVED") && ["OPEN", "KOT_SENT"].includes(order.status)) {
        order.status = "SERVED";
      }
      return { ok: true, order, response: order, expectItem: { id: item.id, status: route.status! } };
    }
    case "pay": {
      const method = String(body?.method ?? "").toUpperCase();
      if (method === "GATEWAY") return fail("Online payments need an internet connection. Take cash, card machine or UPI instead.", 503);
      if (order.status === "PAID") return fail("Order is already paid");
      if (order.status !== "BILLED") return fail("Order must be billed before payment");
      const amount = Number(body?.amount);
      if (!(amount > 0)) return fail("Payment amount must be greater than zero");
      const paid = money((order._paid ?? 0) + amount);
      const due = money(order.grandTotal - (order._paid ?? 0));
      if (money(amount) > due) return fail(`Amount exceeds the amount due (${due})`);
      order._paid = paid;
      if (paid >= order.grandTotal) order.status = "PAID";
      const response = { id: crypto.randomUUID(), orderId: order.id, method, amount: money(amount), status: "CAPTURED" };
      return { ok: true, order, response, expectStatuses: undefined };
    }
    default:
      return fail("This action is not available offline", 503);
  }
}

/** Replace/append locally-modified orders in a list or detail response from the server (or from cache). */
export function mergeOverlay(url: URL, data: any, overlay: OrderLocal[]): any {
  const pending = overlay.filter((o) => o._pending);
  if (pending.length === 0) return data;
  const byId = new Map(pending.map((o) => [o.id, o]));
  const strip = (o: OrderLocal) => {
    const { _pending, _paid, ...rest } = o;
    return rest;
  };

  const segs = url.pathname.slice(BASE.length).split("/").filter(Boolean);
  if (segs.length === 1) {
    const local = byId.get(decodeURIComponent(segs[0]));
    return local ? strip(local) : data;
  }
  if (segs.length === 0 && Array.isArray(data)) {
    const outletId = url.searchParams.get("outletId");
    const activeOnly = url.searchParams.get("active") === "true";
    const seen = new Set<string>();
    const out = data.map((o: any) => {
      const local = byId.get(o?.id);
      if (!local) return o;
      seen.add(o.id);
      return strip(local);
    });
    for (const local of pending) {
      if (seen.has(local.id)) continue;
      if (outletId && local.outletId && local.outletId !== outletId) continue;
      if (activeOnly && !ACTIVE_STATUSES.includes(local.status)) continue;
      out.unshift(strip(local));
    }
    return out;
  }
  return data;
}
