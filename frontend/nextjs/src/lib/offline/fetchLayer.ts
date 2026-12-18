/**
 * Offline-first wrapper around window.fetch for the staff POS.
 *
 * - GET /api/v1/*: network first; the response is cached in IndexedDB. If the network is down, slow or the
 *   server is asleep (5xx/429), the last cached copy is served instead.
 * - Order mutations (create, add/cancel item, serve, bill, pay cash/card/UPI, status changes): when offline
 *   they are applied to a local copy of the order, queued in an outbox and replayed in order when the
 *   connection returns. Order and item ids are generated here so replays are idempotent on the server.
 * - Everything else (admin edits, online payments, discounts...) fails with a clear "needs internet" message.
 */
import { applyLocal, matchRoute, mergeOverlay } from "./localOrders";
import { captureRawFetch, isNetworkError, isServerDown, rawFetch, withTimeout } from "./net";
import { getOfflineState, listOutbox, refreshCounts } from "./state";
import { API_BASE, cacheGet, cachePut, findOrder, outboxAdd, overlayAll, overlayPut, parseJson } from "./store";
import { kickSync } from "./sync";
import type { OutboxOp } from "./types";

let installed = false;

const NO_CACHE_PREFIXES = ["/api/v1/auth", "/api/v1/support", "/api/v1/payments", "/api/v1/customer"];

function cacheable(path: string) {
  return path.startsWith("/api/v1/") && !NO_CACHE_PREFIXES.some((p) => path.startsWith(p));
}

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...extra } });

const offlineRefusal = () =>
  json(503, { message: "You're offline. This action needs an internet connection." }, { "x-fg-offline": "1" });

function headerOf(input: RequestInfo | URL, init: RequestInit | undefined, name: string): string | undefined {
  const fromInit = init?.headers;
  if (fromInit) {
    if (fromInit instanceof Headers) return fromInit.get(name) ?? undefined;
    if (Array.isArray(fromInit)) return fromInit.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
    const rec = fromInit as Record<string, string>;
    const k = Object.keys(rec).find((x) => x.toLowerCase() === name.toLowerCase());
    if (k) return rec[k];
  }
  if (typeof Request !== "undefined" && input instanceof Request) return input.headers.get(name) ?? undefined;
  return undefined;
}

async function readBody(input: RequestInfo | URL, init?: RequestInit): Promise<any> {
  let text: string | null = null;
  if (typeof init?.body === "string") text = init.body;
  else if (typeof Request !== "undefined" && input instanceof Request) text = await input.clone().text();
  if (!text) return {};
  return parseJson<any>(text) ?? {};
}

/* ----------------------------- GET ----------------------------- */

async function applyOverlay(url: URL, res: Response): Promise<Response> {
  if (!url.pathname.startsWith("/api/v1/pos/orders")) return res;
  const overlay = await overlayAll();
  if (!overlay.some((o) => o._pending)) return res;
  const data = await res.clone().json().catch(() => null);
  if (data == null) return res;
  return json(res.status, mergeOverlay(url, data, overlay), { "x-fg-offline": res.headers.get("x-fg-offline") ?? "" });
}

async function handleGet(url: URL, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const full = url.toString();
  const canCache = cacheable(url.pathname);
  const cached = canCache ? await cacheGet(full) : undefined;

  const fromCache = async (): Promise<Response | null> => {
    if (!cached && url.pathname.startsWith("/api/v1/pos/orders")) {
      // Never fetched online (e.g. an order created while offline): answer from the local copy.
      const segs = url.pathname.slice("/api/v1/pos/orders".length).split("/").filter(Boolean);
      const headers = { "content-type": "application/json", "x-fg-offline": "1" };
      if (segs.length === 1) {
        const o = await findOrder(decodeURIComponent(segs[0]));
        if (!o) return null;
        const { _pending, _paid, ...rest } = o;
        return new Response(JSON.stringify(rest), { status: 200, headers });
      }
      if (segs.length === 0) return applyOverlay(url, new Response("[]", { status: 200, headers }));
    }
    if (!cached) return null;
    return applyOverlay(
      url,
      new Response(cached.body, { status: cached.status, headers: { "content-type": cached.contentType, "x-fg-offline": "1" } })
    );
  };

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const c = await fromCache();
    if (c) return c;
  }

  try {
    // With a cached copy we only wait a few seconds: a slow connection is as bad as none at a busy counter.
    const live = rawFetch(input, init);
    const res = await (cached ? withTimeout(live, 6000) : live);
    if (res.ok && canCache) {
      res
        .clone()
        .text()
        .then((body) => cachePut(full, res.status, res.headers.get("content-type") ?? "application/json", body))
        .catch(() => undefined);
    }
    if (isServerDown(res.status)) {
      const c = await fromCache();
      if (c) return c;
    }
    return res.ok ? await applyOverlay(url, res) : res;
  } catch (e) {
    if (isNetworkError(e)) {
      const c = await fromCache();
      if (c) return c;
    }
    throw e;
  }
}

/* --------------------------- mutations -------------------------- */

async function handleMutation(url: URL, method: string, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const route = matchRoute(method, url.pathname);
  if (!route) {
    if (typeof navigator !== "undefined" && !navigator.onLine) return offlineRefusal();
    try {
      return await rawFetch(input, init);
    } catch (e) {
      if (isNetworkError(e)) return offlineRefusal();
      throw e;
    }
  }

  const body = await readBody(input, init);
  // Ids are fixed here, once, so a retry after a timed-out request cannot create a duplicate.
  if (route.kind === "create") {
    body.id = body.id ?? crypto.randomUUID();
    body.clientCreatedAt = body.clientCreatedAt ?? new Date().toISOString();
    route.orderId = body.id;
  } else if (route.kind === "addItem") {
    body.id = body.id ?? crypto.randomUUID();
  }
  const orderId = route.orderId!;
  const idemKey = headerOf(input, init, "Idempotency-Key") ?? (route.kind === "pay" ? crypto.randomUUID() : undefined);
  const serialized = JSON.stringify(body);

  const queued = (await listOutbox()).some((o) => o.orderId === orderId);
  if (!queued && typeof navigator !== "undefined" && navigator.onLine) {
    try {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (idemKey) headers.set("Idempotency-Key", idemKey);
      const res = await withTimeout(rawFetch(url.toString(), { method, headers, body: serialized, cache: "no-store" }), 15000);
      if (!isServerDown(res.status)) return res;
    } catch (e) {
      if (!isNetworkError(e)) throw e;
    }
  }

  // Offline (or server unreachable): apply locally and queue for replay.
  const result = await applyLocal(route, body, url.searchParams);
  if (!result.ok) return json(result.status, { message: result.message }, { "x-fg-offline": "1" });

  const op: OutboxOp = {
    orderId,
    kind: route.kind,
    method,
    path: url.pathname + url.search,
    body: serialized,
    idempotencyKey: idemKey,
    createdAt: Date.now(),
    attempts: 0,
    state: "pending",
    expectStatuses: result.expectStatuses,
    expectItem: result.expectItem,
  };
  await outboxAdd(op);
  await overlayPut(result.order);
  await refreshCounts();
  if (getOfflineState().online) kickSync();
  return json(200, result.response, { "x-fg-offline": "1" });
}

/* ---------------------------- install --------------------------- */

export function installOfflineFetch() {
  if (installed || typeof window === "undefined" || typeof indexedDB === "undefined") return;
  installed = true;
  captureRawFetch();
  const patched: typeof fetch = async (input, init) => {
    let url: URL;
    let method = "GET";
    try {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      url = new URL(raw, window.location.href);
      method = (init?.method ?? (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET")).toUpperCase();
    } catch {
      return rawFetch(input, init);
    }
    const isApi = url.toString().startsWith(API_BASE) && url.pathname.startsWith("/api/v1/");
    if (!isApi) return rawFetch(input, init);
    if (method === "GET") return handleGet(url, input, init);
    return handleMutation(url, method, input, init);
  };
  window.fetch = patched;
}
