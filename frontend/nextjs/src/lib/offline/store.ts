import { idb } from "./idb";
import type { OrderLocal, OutboxOp } from "./types";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8080";

export function staffToken(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem("fg_staff_access_token");
}

export function jwtClaims(): Record<string, any> {
  const t = staffToken();
  if (!t) return {};
  try {
    const part = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(part))));
  } catch {
    return {};
  }
}

/** Cached data is per signed-in staff member so one login never sees another's cache. */
export function scope(): string {
  const c = jwtClaims();
  return String(c.sub ?? c.employeeId ?? "anon");
}

export type CacheEntry = {
  key: string;
  url: string;
  status: number;
  contentType: string;
  body: string;
  savedAt: number;
};

const cacheKey = (url: string) => `${scope()}|${url}`;

export async function cachePut(url: string, status: number, contentType: string, body: string) {
  try {
    await idb.put<CacheEntry>("cache", { key: cacheKey(url), url, status, contentType, body, savedAt: Date.now() });
  } catch {
    // Quota or private mode: caching is best-effort.
  }
}

export async function cacheGet(url: string): Promise<CacheEntry | undefined> {
  try {
    return await idb.get<CacheEntry>("cache", cacheKey(url));
  } catch {
    return undefined;
  }
}

export async function cacheScan(match: (url: string) => boolean): Promise<CacheEntry[]> {
  try {
    const prefix = `${scope()}|`;
    const all = await idb.getAll<CacheEntry>("cache");
    return all.filter((e) => e.key.startsWith(prefix) && match(e.url));
  } catch {
    return [];
  }
}

export function parseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function asArray(v: any): any[] {
  if (Array.isArray(v)) return v;
  if (v && Array.isArray(v.content)) return v.content;
  return [];
}

/* ---------- local order overlay ---------- */

export async function overlayGet(id: string): Promise<OrderLocal | undefined> {
  try {
    return await idb.get<OrderLocal>("orders", id);
  } catch {
    return undefined;
  }
}

export async function overlayAll(): Promise<OrderLocal[]> {
  try {
    return await idb.getAll<OrderLocal>("orders");
  } catch {
    return [];
  }
}

export const overlayPut = (o: OrderLocal) => idb.put("orders", o);
export const overlayDrop = (id: string) => idb.delete("orders", id).catch(() => undefined);

/** Latest known copy of an order: unsynced local edits first, then anything the app has cached. */
export async function findOrder(id: string): Promise<OrderLocal | undefined> {
  const local = await overlayGet(id);
  if (local) return local;
  const entries = await cacheScan((u) => u.includes("/api/v1/pos/orders"));
  let best: OrderLocal | undefined;
  for (const e of entries) {
    const data = parseJson<any>(e.body);
    const found = Array.isArray(data) ? data.find((o: any) => o?.id === id) : data?.id === id ? data : undefined;
    if (found) best = found as OrderLocal;
  }
  return best;
}

export async function findMenuItem(itemId: string): Promise<any | undefined> {
  const entries = await cacheScan((u) => u.includes("/menu/items"));
  for (const e of entries) {
    const hit = asArray(parseJson<any>(e.body)).find((i: any) => i?.id === itemId);
    if (hit) return hit;
  }
  return undefined;
}

export async function findTableName(tableId: string): Promise<string | null> {
  const entries = await cacheScan((u) => u.includes("/tables"));
  for (const e of entries) {
    const hit = asArray(parseJson<any>(e.body)).find((t: any) => t?.id === tableId);
    if (hit) return hit.name ?? hit.tableName ?? null;
  }
  return null;
}

/** Order-type price override, if the outlet uses them and the list was cached. */
export async function orderTypePrice(itemId: string, orderType: string): Promise<{ price: number | null; available: boolean } | null> {
  const entries = await cacheScan((u) => u.includes("/menu/order-type-pricing") && !u.includes("/items/"));
  for (const e of entries) {
    const data = parseJson<any>(e.body);
    if (!data?.enabled) continue;
    const row = (data.entries ?? []).find((x: any) => x.menuItemId === itemId && x.orderType === orderType);
    if (row) return { price: row.price ?? null, available: row.available !== false };
  }
  return null;
}

/* ---------- outbox ---------- */

export const outboxAdd = (op: OutboxOp) => idb.add("outbox", op);
export const outboxPut = (op: OutboxOp) => idb.put("outbox", op);
export const outboxDelete = (seq: number) => idb.delete("outbox", seq);
