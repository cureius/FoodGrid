import { idb } from "./idb";
import type { OfflineState, OutboxOp } from "./types";

let state: OfflineState = {
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  pending: 0,
  failed: 0,
  syncing: false,
  authBlocked: false,
  lastSyncedAt: null,
};

const listeners = new Set<() => void>();

export function getOfflineState(): OfflineState {
  return state;
}

export function setOfflineState(patch: Partial<OfflineState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function subscribeOffline(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export async function listOutbox(): Promise<OutboxOp[]> {
  const ops = await idb.getAll<OutboxOp>("outbox");
  return ops.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

export async function refreshCounts() {
  try {
    const ops = await listOutbox();
    setOfflineState({
      pending: ops.filter((o) => o.state === "pending").length,
      failed: ops.filter((o) => o.state === "failed").length,
    });
  } catch {
    // IndexedDB unavailable: nothing queued.
  }
}
