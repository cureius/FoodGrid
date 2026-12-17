"use client";

import React, { useEffect, useMemo, useState } from "react";
import { listFloors, type FloorResponse } from "@/lib/api/clientAdmin";
import {
  IDLE_TONE, INACTIVE_TONE, PlanBackdrop, TableGlyph, WallLines, parseWalls, placedFromTable, type PlanTable, type Placed,
} from "./FloorPlanShared";
import { usePanZoom } from "./usePanZoom";

/** Read-only picture of the drawn floors with their tables and seats. */
export default function FloorPlanViewer({ outletId, tables, refreshKey, onEdit }: {
  outletId: string;
  tables: PlanTable[];
  /** change to force a reload of the floors (e.g. after the editor saved) */
  refreshKey?: number;
  onEdit: () => void;
}) {
  const [floors, setFloors] = useState<FloorResponse[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listFloors(outletId)
      .then((fl) => {
        if (cancelled) return;
        setFloors(fl);
        setActiveId((cur) => (cur && fl.some((f) => f.id === cur) ? cur : fl[0]?.id ?? null));
        setError(null);
      })
      .catch((e) => !cancelled && setError(e?.message || "Failed to load floors"))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [outletId, refreshKey]);

  const floor = floors.find((f) => f.id === activeId) ?? null;
  const walls = useMemo(() => parseWalls(floor?.layoutJson), [floor]);
  const placed = useMemo(
    () => (floor ? tables.filter((t) => t.floorId === floor.id).map((t) => ({ t, p: placedFromTable(t) })).filter((x): x is { t: PlanTable; p: Placed } => !!x.p) : []),
    [tables, floor]
  );
  const unplacedCount = tables.filter((t) => !t.floorId).length;

  const pz = usePanZoom(floor ? { w: floor.width, h: floor.height } : null, activeId);

  const chip = (active: boolean): React.CSSProperties => ({
    padding: "8px 14px", borderRadius: 10, fontWeight: 700, fontSize: 13, cursor: "pointer",
    border: `1px solid ${active ? "var(--primary)" : "var(--component-border)"}`,
    background: active ? "var(--primary)" : "var(--bg-surface)", color: active ? "#fff" : "var(--text-primary)",
  });

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-secondary)" }}>Loading floor plan…</div>;
  if (error) return <div style={{ padding: 40, textAlign: "center", color: "var(--danger)" }}>{error}</div>;

  if (floors.length === 0) {
    return (
      <div style={{ padding: 48, textAlign: "center", background: "var(--bg-surface)", border: "1px dashed var(--component-border)", borderRadius: 16 }}>
        <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 8 }}>No floor plan yet</div>
        <p style={{ color: "var(--text-secondary)", maxWidth: 440, margin: "0 auto 18px", lineHeight: 1.5 }}>
          Draw the structure of your cafe, then drag your tables onto it and set how many guests each one seats.
        </p>
        <button type="button" onClick={onEdit} style={{ ...chip(true), padding: "12px 20px" }}>Draw floor plan</button>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {floors.map((f) => <button key={f.id} type="button" style={chip(f.id === activeId)} onClick={() => setActiveId(f.id)}>{f.name}</button>)}
        <div style={{ flex: 1 }} />
        {unplacedCount > 0 ? <span style={{ fontSize: 12, color: "var(--warning)", fontWeight: 700 }}>{unplacedCount} table{unplacedCount === 1 ? "" : "s"} not placed yet</span> : null}
        <button type="button" style={chip(false)} onClick={onEdit}>Edit floor plan</button>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" style={chip(false)} onClick={() => pz.zoomTo(pz.view.zoom / 1.2)} aria-label="Zoom out">−</button>
        <button type="button" style={{ ...chip(false), minWidth: 62 }} onClick={() => pz.zoomTo(1)} title="Reset to 100%">{Math.round(pz.view.zoom * 100)}%</button>
        <button type="button" style={chip(false)} onClick={() => pz.zoomTo(pz.view.zoom * 1.2)} aria-label="Zoom in">+</button>
        <button type="button" style={chip(false)} onClick={pz.fit}>Fit</button>
        <span style={{ fontSize: 11, color: "var(--text-tertiary)" }}>Scroll or drag to move around · Ctrl/⌘ + scroll or pinch to zoom</span>
      </div>
      <div
        ref={pz.ref}
        onPointerDown={(e) => pz.startPan(e)}
        style={{ position: "relative", overflow: "hidden", height: "min(68vh, 640px)", minHeight: 360, background: "var(--bg-tertiary)", border: "1px solid var(--component-border)", borderRadius: 14, cursor: pz.panning ? "grabbing" : "grab", touchAction: "none" }}
      >
        {floor ? (
          <div style={{ position: "absolute", left: 0, top: 0, transform: `translate(${pz.view.x}px, ${pz.view.y}px)`, transformOrigin: "0 0", willChange: "transform" }}>
            <PlanBackdrop floor={floor} zoom={pz.view.zoom} style={{ display: "block", background: "var(--bg-secondary)", borderRadius: 4, boxShadow: "var(--shadow-lg)", border: "1px solid var(--component-border)", userSelect: "none" }}>
              <WallLines walls={walls} />
              {placed.map(({ t, p }) => (
                <TableGlyph key={t.id} p={p} code={t.tableCode} name={t.displayName} tone={t.status === "INACTIVE" ? INACTIVE_TONE : IDLE_TONE} dashed={t.status === "INACTIVE"} />
              ))}
            </PlanBackdrop>
          </div>
        ) : null}
      </div>
      <div style={{ display: "flex", gap: 16, fontSize: 12, color: "var(--text-secondary)", flexWrap: "wrap" }}>
        <span>{placed.length} tables · {placed.reduce((s, x) => s + x.p.capacity, 0)} seats on this floor</span>
        <span>Dashed outline = inactive table · small circles = seats</span>
      </div>
    </div>
  );
}
