"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, Users, Clock, LayoutGrid, Map as MapIcon } from "lucide-react";
import LiveFloorMap from "./floorplan/LiveFloorMap";
import { usePersistedState } from "@/lib/usePersistedState";
import { listTables, listFloors, listActiveOrders, type FloorResponse, type OrderResponse } from "@/lib/api/clientAdmin";

const RUNNING = ["OPEN", "KOT_SENT", "SERVED", "BILLED"];
const TONE: Record<string, string> = {
  AVAILABLE: "var(--success)",
  IN_PROGRESS: "var(--warning)",
  BILLED: "var(--info)",
  DISABLED: "var(--text-tertiary)",
};
const tint = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;

function since(iso?: string) {
  if (!iso) return "";
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Table grid like the POS page: pick a vacant table to start an order, or a running one to resume it. */
export default function TablePicker({
  outletId,
  onPickVacant,
  onPickRunning,
}: {
  outletId: string;
  onPickVacant: (tableId: string) => void;
  onPickRunning: (orderId: string) => void;
}) {
  const [tables, setTables] = useState<any[]>([]);
  const [orders, setOrders] = useState<OrderResponse[]>([]);
  const [floors, setFloors] = useState<FloorResponse[]>([]);
  const [floor, setFloor] = useState("all");
  const [loading, setLoading] = useState(true);
  // Same preference as the POS page
  const [layoutMode, setLayoutMode] = usePersistedState<"grid" | "floor">("fg_pos:layout", "grid", { storage: "local" });

  const load = useCallback(async () => {
    listFloors(outletId).then((f) => setFloors(f || [])).catch(() => {});
    try {
      const [t, o] = await Promise.all([listTables(outletId), listActiveOrders(outletId)]);
      setTables(t || []);
      setOrders(o || []);
    } catch (e) {
      console.error("Failed to load tables:", e);
    } finally {
      setLoading(false);
    }
  }, [outletId]);

  useEffect(() => { setLoading(true); load(); }, [load]);

  const data = useMemo(() => {
    const active = new Map<string, OrderResponse>();
    orders.forEach((o) => { if (o.tableId && RUNNING.includes(o.status)) active.set(o.tableId, o); });
    return tables.map((t) => {
      const activeOrder = active.get(t.id);
      const status = activeOrder ? (activeOrder.status === "BILLED" ? "BILLED" : "IN_PROGRESS") : t.status === "INACTIVE" ? "DISABLED" : "AVAILABLE";
      const label = status === "BILLED" ? "Billed" : status === "IN_PROGRESS" ? "Running" : status === "DISABLED" ? "N/A" : "Vacant";
      return { ...t, status, label, activeOrder };
    });
  }, [tables, orders]);

  const floorIds = new Set(floors.map((f) => f.id));
  const tabs = [{ id: "all", name: "All" }, ...floors.map((f) => ({ id: f.id, name: f.name })),
    ...(floors.length > 0 && data.some((t) => !floorIds.has(t.floorId)) ? [{ id: "unassigned", name: "Unassigned" }] : [])];
  const shown = data.filter((t) => floor === "all" || (floor === "unassigned" ? !floorIds.has(t.floorId) : t.floorId === floor));

  const activeFloorObj = floors.find((f) => f.id === floor) ?? null;
  const floorMode = layoutMode === "floor" && !!activeFloorObj;

  const pick = (t: any) => {
    if (t.status === "DISABLED") return;
    if (t.activeOrder) onPickRunning(t.activeOrder.id);
    else onPickVacant(t.id);
  };

  if (loading) {
    return <div style={{ display: "flex", justifyContent: "center", padding: 80 }}><Loader2 size={28} className="animate-spin" style={{ color: "var(--primary)" }} /></div>;
  }

  return (
    <div style={{ padding: "24px 20px", width: "100%", boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, color: "var(--text-primary)" }}>Select a table</div>
          <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>Pick a vacant table to start an order, or a running one to continue it.</div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {activeFloorObj && (
          <div role="group" aria-label="Table layout" style={{ display: "inline-flex", border: "1px solid var(--component-border)", borderRadius: 10, overflow: "hidden" }}>
            {([["grid", "Grid", <LayoutGrid key="g" size={14} />], ["floor", "Floor", <MapIcon key="f" size={14} />]] as const).map(([m, label, icon]) => (
              <button key={m} type="button" onClick={() => setLayoutMode(m)}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 12px", border: "none", fontWeight: 700, fontSize: 13, cursor: "pointer", background: layoutMode === m ? "var(--primary-light)" : "var(--bg-surface)", color: layoutMode === m ? "var(--primary)" : "var(--text-secondary)" }}>
                {icon} {label}
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={load} aria-label="Refresh tables"
          style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 10, border: "1px solid var(--component-border)", background: "var(--bg-surface)", color: "var(--text-primary)", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
          <RefreshCw size={14} /> Refresh
        </button>
        </div>
      </div>

      {tabs.length > 1 && (
        <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
          {tabs.map((f) => (
            <button key={f.id} type="button" onClick={() => setFloor(f.id)}
              style={{ padding: "7px 14px", borderRadius: 999, border: `1px solid ${floor === f.id ? "var(--primary)" : "var(--component-border)"}`, background: floor === f.id ? "var(--primary-light)" : "var(--bg-surface)", color: floor === f.id ? "var(--primary)" : "var(--text-secondary)", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
              {f.name}
            </button>
          ))}
        </div>
      )}

      {floorMode && activeFloorObj ? (
        <LiveFloorMap
          floor={activeFloorObj}
          tables={shown.map((t) => ({ ...t, statusText: t.label }))}
          matches={() => true}
          onOpen={pick}
          onMove={pick}
        />
      ) : (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 14 }}>
        {shown.map((t) => {
          const tone = TONE[t.status];
          const clickable = t.status !== "DISABLED";
          return (
            <button key={t.id} type="button" onClick={() => pick(t)} disabled={!clickable}
              style={{ padding: 0, textAlign: "center", overflow: "hidden", minHeight: 130, display: "flex", flexDirection: "column", borderRadius: 16, border: "1px solid var(--component-border)", background: "var(--bg-surface)", boxShadow: "var(--shadow-sm)", cursor: clickable ? "pointer" : "not-allowed", opacity: clickable ? 1 : 0.6 }}>
              <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 14px", fontWeight: 800, fontSize: 14, color: tone, background: tint(tone, 14), borderBottom: `1px solid ${tint(tone, 22)}` }}>
                <span>{t.tableCode}</span><Users size={12} strokeWidth={3} />
              </span>
              <span style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 12, gap: 4 }}>
                {t.activeOrder ? (
                  <>
                    <span style={{ fontSize: 20, fontWeight: 800, color: "var(--text-primary)" }}>₹{t.activeOrder.grandTotal}</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}><Clock size={12} /> {since(t.activeOrder.createdAt)}</span>
                  </>
                ) : (
                  <span style={{ fontSize: 13, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.4, color: tone }}>{t.label}</span>
                )}
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 600, color: "var(--text-secondary)", marginTop: 4 }}><Users size={10} /> PAX: {t.capacity}</span>
              </span>
            </button>
          );
        })}
      </div>
      )}
      {!floorMode && shown.length === 0 && <div style={{ textAlign: "center", padding: "80px 0", color: "var(--text-tertiary)" }}>No tables found</div>}
    </div>
  );
}
