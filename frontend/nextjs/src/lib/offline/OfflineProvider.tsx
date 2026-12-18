"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import { installOfflineFetch } from "./fetchLayer";
import { getOfflineState, listOutbox, subscribeOffline } from "./state";
import { discardOp, initSyncListeners, kickSync, retryOp } from "./sync";
import type { OutboxOp } from "./types";

// Must run before any page effect issues its first request, so install at module load (browser only).
installOfflineFetch();

const STAFF_ROUTES = ["/pos", "/orders", "/orders/new", "/tables", "/dashboard", "/history", "/payments", "/outlets", "/inventory"];

function useOfflineState() {
  return useSyncExternalStore(subscribeOffline, getOfflineState, getOfflineState);
}

function describe(op: OutboxOp): string {
  const labels: Record<OutboxOp["kind"], string> = {
    create: "New order",
    addItem: "Add item",
    cancelItem: "Cancel item",
    serve: "Mark served",
    bill: "Generate bill",
    pay: "Payment",
    status: "Status change",
    itemStatus: "Item status",
  };
  let extra = "";
  try {
    const b = op.body ? JSON.parse(op.body) : {};
    if (op.kind === "pay") extra = ` (${b.method} ${b.amount})`;
  } catch {
    // ignore
  }
  return `${labels[op.kind]}${extra} - order ${op.orderId.slice(0, 8)}`;
}

export function OfflineProvider({ children }: { readonly children: React.ReactNode }) {
  useEffect(() => {
    const stop = initSyncListeners();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => {
          // Warm the app shell so every staff screen opens offline even if it was never visited.
          reg.active?.postMessage({ type: "warm", urls: STAFF_ROUTES });
        })
        .catch(() => undefined);
    }
    return stop;
  }, []);

  return (
    <>
      {children}
      <OfflineStatus />
    </>
  );
}

function OfflineStatus() {
  const s = useOfflineState();
  const [open, setOpen] = useState(false);
  const [ops, setOps] = useState<OutboxOp[]>([]);

  useEffect(() => {
    if (open) void listOutbox().then(setOps);
  }, [open, s.pending, s.failed]);

  const needsAttention = s.failed > 0;
  const visible = !s.online || s.pending > 0 || needsAttention || s.authBlocked;
  if (!visible) return null;

  let tone = "#b45309";
  let text = "";
  if (!s.online) text = `Offline - orders are saved on this device${s.pending ? ` (${s.pending} waiting to sync)` : ""}`;
  else if (s.authBlocked) text = `Session expired - sign in again to sync ${s.pending} saved change${s.pending === 1 ? "" : "s"}`;
  else if (s.syncing) text = `Syncing ${s.pending} change${s.pending === 1 ? "" : "s"}...`;
  else if (s.pending > 0) text = `${s.pending} change${s.pending === 1 ? "" : "s"} waiting to sync`;
  if (needsAttention) {
    tone = "#b91c1c";
    text = `${text ? text + " | " : ""}${s.failed} change${s.failed === 1 ? "" : "s"} need attention`;
  }

  return (
    <div style={{ position: "fixed", left: 16, bottom: 16, zIndex: 2000, maxWidth: "min(460px, calc(100vw - 32px))", fontSize: 13 }}>
      {open && (
        <div
          style={{
            marginBottom: 8,
            background: "var(--component-bg, #fff)",
            color: "var(--text-primary, #111)",
            border: "1px solid var(--component-border, #ddd)",
            borderRadius: 12,
            boxShadow: "0 8px 28px rgba(0,0,0,.2)",
            padding: 12,
            maxHeight: 320,
            overflow: "auto",
          }}
        >
          {ops.length === 0 && <div>Nothing queued.</div>}
          {ops.map((op) => (
            <div key={op.seq} style={{ padding: "8px 0", borderBottom: "1px solid var(--component-border, #eee)" }}>
              <div style={{ fontWeight: 600 }}>{describe(op)}</div>
              {op.state === "failed" ? (
                <>
                  <div style={{ color: "#b91c1c", margin: "2px 0 6px" }}>{op.error}</div>
                  <button onClick={() => retryOp(op.seq!)} style={btn}>Retry</button>{" "}
                  <button
                    onClick={() => {
                      if (window.confirm("Discard this change? It will not be sent to the server.")) void discardOp(op.seq!);
                    }}
                    style={{ ...btn, color: "#b91c1c" }}
                  >
                    Discard
                  </button>
                </>
              ) : (
                <div style={{ opacity: 0.7 }}>Waiting to sync</div>
              )}
            </div>
          ))}
        </div>
      )}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          background: tone,
          color: "#fff",
          padding: "10px 14px",
          borderRadius: 999,
          boxShadow: "0 6px 20px rgba(0,0,0,.25)",
        }}
      >
        <span style={{ flex: 1 }}>{text}</span>
        {s.online && s.pending > 0 && !s.syncing && !s.authBlocked && (
          <button onClick={kickSync} style={pill}>Sync now</button>
        )}
        {(s.pending > 0 || s.failed > 0) && (
          <button onClick={() => setOpen((v) => !v)} style={pill}>{open ? "Hide" : "Details"}</button>
        )}
      </div>
    </div>
  );
}

const btn: React.CSSProperties = {
  border: "1px solid var(--component-border, #ccc)",
  background: "transparent",
  color: "inherit",
  borderRadius: 8,
  padding: "4px 10px",
  cursor: "pointer",
};

const pill: React.CSSProperties = {
  border: "1px solid rgba(255,255,255,.6)",
  background: "transparent",
  color: "#fff",
  borderRadius: 999,
  padding: "2px 10px",
  cursor: "pointer",
  fontSize: 12,
};
