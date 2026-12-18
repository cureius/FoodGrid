import { idb } from "./idb";
import { isNetworkError, isServerDown, rawFetch, withTimeout } from "./net";
import { getOfflineState, listOutbox, refreshCounts, setOfflineState } from "./state";
import { API_BASE, cachePut, outboxDelete, outboxPut, overlayDrop, parseJson, staffToken } from "./store";
import type { OutboxOp } from "./types";

let running = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let backoff = 5000;

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void drain();
  }, backoff);
  backoff = Math.min(backoff * 2, 60000);
}

/** Does the server already show the outcome of this op? Used when a replay is rejected as a duplicate. */
async function alreadyApplied(op: OutboxOp, headers: Record<string, string>): Promise<boolean | "unreachable"> {
  if (!op.expectStatuses && !op.expectItem) return false;
  try {
    const res = await withTimeout(rawFetch(`${API_BASE}/api/v1/pos/orders/${encodeURIComponent(op.orderId)}`, { headers }), 15000);
    if (isServerDown(res.status)) return "unreachable";
    if (!res.ok) return false;
    const order = await res.json();
    if (op.expectStatuses?.includes(order.status)) return true;
    if (op.expectItem) {
      const item = (order.items ?? []).find((i: any) => i.id === op.expectItem!.id);
      if (item?.status === op.expectItem.status) return true;
    }
    return false;
  } catch {
    return "unreachable";
  }
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (body?.message) return String(body.message);
  } catch {
    // ignore
  }
  return `Server rejected this change (${res.status})`;
}

export async function drain(): Promise<void> {
  if (running) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  running = true;
  setOfflineState({ syncing: true });
  let processed = 0;

  try {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const ops = await listOutbox();
      const blocked = new Set(ops.filter((o) => o.state === "failed").map((o) => o.orderId));
      const next = ops.find((o) => o.state === "pending" && !blocked.has(o.orderId));
      if (!next) break;

      const token = staffToken();
      if (!token) {
        setOfflineState({ authBlocked: true });
        return;
      }
      const headers: Record<string, string> = { "content-type": "application/json", Authorization: `Bearer ${token}` };
      if (next.idempotencyKey) headers["Idempotency-Key"] = next.idempotencyKey;

      let res: Response;
      try {
        res = await withTimeout(rawFetch(`${API_BASE}${next.path}`, { method: next.method, headers, body: next.body, cache: "no-store" }), 30000);
      } catch (e) {
        if (isNetworkError(e)) {
          scheduleRetry();
          return;
        }
        throw e;
      }

      if (res.status === 401) {
        setOfflineState({ authBlocked: true });
        return;
      }
      if (isServerDown(res.status) || res.status === 503) {
        // Server asleep, restarting, or Cloudflare challenging: keep everything and try again later.
        scheduleRetry();
        return;
      }
      setOfflineState({ authBlocked: false });
      backoff = 5000;

      if (res.ok) {
        const text = await res.text();
        await outboxDelete(next.seq!);
        processed++;
        const data = parseJson<any>(text);
        const remaining = (await listOutbox()).some((o) => o.orderId === next.orderId && o.state === "pending");
        if (!remaining) {
          await overlayDrop(next.orderId);
          if (data?.id && Array.isArray(data?.items)) {
            await cachePut(`${API_BASE}/api/v1/pos/orders/${encodeURIComponent(data.id)}`, 200, "application/json", text);
          }
        }
        continue;
      }

      // 4xx: the server refused. If it is only because this had already been applied, accept it.
      const applied = await alreadyApplied(next, headers);
      if (applied === "unreachable") {
        scheduleRetry();
        return;
      }
      if (applied) {
        await outboxDelete(next.seq!);
        processed++;
        const remaining = (await listOutbox()).some((o) => o.orderId === next.orderId && o.state === "pending");
        if (!remaining) await overlayDrop(next.orderId);
        continue;
      }
      await outboxPut({ ...next, state: "failed", attempts: next.attempts + 1, error: await errorMessage(res) });
      await refreshCounts();
    }
    setOfflineState({ lastSyncedAt: Date.now() });
    if (processed > 0 && typeof window !== "undefined") window.dispatchEvent(new CustomEvent("fg:synced"));
  } finally {
    running = false;
    setOfflineState({ syncing: false });
    await refreshCounts();
  }
}

export function kickSync() {
  void drain();
}

/** Put a failed change back in the queue (e.g. after fixing the cause on the server side). */
export async function retryOp(seq: number) {
  const op = (await listOutbox()).find((o) => o.seq === seq);
  if (!op) return;
  await outboxPut({ ...op, state: "pending", error: undefined });
  await refreshCounts();
  kickSync();
}

/** Give up on a change the server refused. The order's local copy is dropped so the server's version shows again. */
export async function discardOp(seq: number) {
  const ops = await listOutbox();
  const op = ops.find((o) => o.seq === seq);
  if (!op) return;
  await outboxDelete(seq);
  if (op.kind === "create") {
    // Everything else queued for this order depended on the create, so it cannot succeed either.
    for (const o of ops) if (o.orderId === op.orderId && o.seq !== seq) await outboxDelete(o.seq!);
    await overlayDrop(op.orderId);
    await refreshCounts();
    return;
  }
  // Later ops for the same order depended on this one; release them if they were held back, drop overlay if nothing is left.
  const left = ops.filter((o) => o.seq !== seq && o.orderId === op.orderId && o.state === "pending");
  if (left.length === 0) await overlayDrop(op.orderId);
  await refreshCounts();
  kickSync();
}

export async function clearOfflineData() {
  await Promise.all([idb.clear("cache"), idb.clear("orders"), idb.clear("outbox")]);
  await refreshCounts();
}

export function initSyncListeners() {
  if (typeof window === "undefined") return () => {};
  const onOnline = () => {
    setOfflineState({ online: true });
    backoff = 5000;
    kickSync();
  };
  const onOffline = () => setOfflineState({ online: false });
  const onVisible = () => {
    if (document.visibilityState === "visible" && getOfflineState().pending > 0) kickSync();
  };
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);
  const interval = setInterval(() => {
    if (getOfflineState().pending > 0 && navigator.onLine) kickSync();
  }, 20000);
  void refreshCounts().then(() => kickSync());
  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
    clearInterval(interval);
  };
}
