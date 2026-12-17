"use client";

import React from "react";
import { ArrowRightLeft } from "lucide-react";
import type { FloorResponse } from "@/lib/api/clientAdmin";
import {
  INACTIVE_TONE, PlanBackdrop, TableGlyph, WallLines, parseWalls, placedFromTable, type PlanTable, type TableTone,
} from "./FloorPlanShared";
import { usePanZoom } from "./usePanZoom";

const tone = (c: string): TableTone => ({ fill: `color-mix(in srgb, ${c} 16%, transparent)`, stroke: c, text: "var(--text-primary)" });
const TONES: Record<string, TableTone> = {
  AVAILABLE: tone("var(--success)"),
  IN_PROGRESS: tone("var(--warning)"),
  BILLED: tone("var(--info)"),
  DISABLED: INACTIVE_TONE,
};

export type LiveTable = PlanTable & {
  status: string; // AVAILABLE | IN_PROGRESS | BILLED | DISABLED
  statusText: string;
  activeOrder?: { id: string; grandTotal: number | string; createdAt: string } | null;
};

function minutesSince(iso: string) {
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** The floor as it was drawn, with every table in its place showing live status. Click a table to open its order. */
export default function LiveFloorMap({ floor, tables, matches, busyTableId, onOpen, onMove }: {
  floor: FloorResponse;
  tables: LiveTable[];
  /** false = dim the table (search filter) */
  matches: (t: LiveTable) => boolean;
  busyTableId?: string | null;
  onOpen: (t: LiveTable) => void;
  onMove: (t: LiveTable) => void;
}) {
  const pz = usePanZoom({ w: floor.width, h: floor.height }, floor.id);
  const walls = parseWalls(floor.layoutJson);
  const placed = tables
    .map((t) => ({ t, p: placedFromTable(t) }))
    .filter((x): x is { t: LiveTable; p: NonNullable<ReturnType<typeof placedFromTable>> } => !!x.p);

  const btn: React.CSSProperties = {
    padding: "6px 12px", borderRadius: 10, border: "1px solid var(--component-border)", background: "var(--bg-surface)",
    color: "var(--text-primary)", fontWeight: 700, fontSize: 13, cursor: "pointer",
  };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" style={btn} onClick={() => pz.zoomTo(pz.view.zoom / 1.2)} aria-label="Zoom out">−</button>
        <button type="button" style={{ ...btn, minWidth: 62 }} onClick={() => pz.zoomTo(1)} title="Reset to 100%">{Math.round(pz.view.zoom * 100)}%</button>
        <button type="button" style={btn} onClick={() => pz.zoomTo(pz.view.zoom * 1.2)} aria-label="Zoom in">+</button>
        <button type="button" style={btn} onClick={pz.fit}>Fit</button>
        <span style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Tap a table to open its order · drag or scroll to move around · pinch or Ctrl/⌘ + scroll to zoom</span>
      </div>

      <div
        ref={pz.ref}
        onPointerDown={(e) => pz.startPan(e)}
        style={{ position: "relative", overflow: "hidden", height: "calc(100dvh - 400px)", minHeight: 420, background: "var(--bg-tertiary)", border: "1px solid var(--component-border)", borderRadius: "var(--radius-lg)", cursor: pz.panning ? "grabbing" : "grab", touchAction: "none" }}
      >
        <div style={{ position: "absolute", left: 0, top: 0, transform: `translate(${pz.view.x}px, ${pz.view.y}px)`, transformOrigin: "0 0", willChange: "transform" }}>
          <PlanBackdrop floor={floor} zoom={pz.view.zoom} style={{ display: "block", background: "var(--bg-secondary)", borderRadius: 4, boxShadow: "var(--shadow-lg)", border: "1px solid var(--component-border)", userSelect: "none" }}>
            <WallLines walls={walls} />
            {placed.map(({ t, p }) => {
              const disabled = t.status === "DISABLED";
              const sub = t.activeOrder
                ? `₹${t.activeOrder.grandTotal} · ${minutesSince(t.activeOrder.createdAt)}`
                : disabled ? "N/A" : "Vacant";
              const busy = busyTableId === t.id;
              return (
                <g
                  key={t.id}
                  data-table={t.tableCode}
                  style={{ cursor: disabled ? "not-allowed" : "pointer", opacity: busy ? 0.5 : matches(t) ? 1 : 0.22 }}
                  onPointerDown={(e) => { e.stopPropagation(); pz.startPan(e, () => { if (!disabled && !busy) onOpen(t); }); }}
                >
                  <TableGlyph p={p} code={t.tableCode} tone={TONES[t.status] ?? TONES.AVAILABLE} dashed={disabled} sub={sub} />
                  {t.activeOrder ? (
                    <g
                      transform={`translate(${p.x + p.width - 4} ${p.y - 10})`}
                      style={{ cursor: "pointer" }}
                      onPointerDown={(e) => { e.stopPropagation(); pz.startPan(e, () => onMove(t)); }}
                    >
                      <title>Move or merge table</title>
                      <circle r={16} fill="var(--bg-surface)" stroke="var(--component-border)" strokeWidth={2} />
                      <g transform="translate(-9 -9)" style={{ color: "var(--text-secondary)" }}>
                        <ArrowRightLeft size={18} />
                      </g>
                    </g>
                  ) : null}
                </g>
              );
            })}
          </PlanBackdrop>
        </div>
        {placed.length === 0 ? (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 24, pointerEvents: "none" }}>
            <div style={{ maxWidth: 360, color: "var(--text-secondary)" }}>
              <div style={{ fontWeight: 800, fontSize: 16, color: "var(--text-primary)", marginBottom: 6 }}>No tables placed on this floor</div>
              Place them under Tables → Floor plan, or switch back to Grid.
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
