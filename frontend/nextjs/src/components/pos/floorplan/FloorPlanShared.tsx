"use client";

import React from "react";
import type { FloorResponse, TableShape } from "@/lib/api/clientAdmin";

export const GRID = 10;
export const SEAT_R = 9;
export const SEAT_GAP = 6;

export type Wall = { id: string; x1: number; y1: number; x2: number; y2: number };

export type Placed = {
  tableId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  shape: TableShape;
  capacity: number;
};

export type PlanTable = {
  id: string;
  tableCode: string;
  displayName: string;
  capacity: number;
  status: string;
  floorId?: string | null;
  posX?: number | null;
  posY?: number | null;
  width?: number | null;
  height?: number | null;
  rotation?: number | null;
  shape?: string | null;
};

export const snap = (v: number) => Math.round(v / GRID) * GRID;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const uid = () => Math.random().toString(36).slice(2, 10);

export function parseWalls(layoutJson: string | null | undefined): Wall[] {
  if (!layoutJson) return [];
  try {
    const parsed = JSON.parse(layoutJson);
    return Array.isArray(parsed?.walls)
      ? parsed.walls
          .filter((w: any) => [w?.x1, w?.y1, w?.x2, w?.y2].every((n) => typeof n === "number"))
          .map((w: any) => ({ id: String(w.id ?? uid()), x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }))
      : [];
  } catch {
    return [];
  }
}

export function serializeLayout(walls: Wall[]): string {
  return JSON.stringify({ walls });
}

/** Sensible footprint for a table that has just been placed. */
export function defaultSize(shape: TableShape, capacity: number): { width: number; height: number } {
  if (shape === "ROUND") {
    const d = capacity <= 2 ? 80 : capacity <= 4 ? 100 : capacity <= 6 ? 130 : 160;
    return { width: d, height: d };
  }
  if (shape === "SQUARE") {
    const d = capacity <= 2 ? 80 : capacity <= 4 ? 100 : 120;
    return { width: d, height: d };
  }
  if (capacity <= 2) return { width: 100, height: 70 };
  if (capacity <= 4) return { width: 120, height: 80 };
  if (capacity <= 6) return { width: 170, height: 90 };
  return { width: 220, height: 100 };
}

export function placedFromTable(t: PlanTable): Placed | null {
  if (!t.floorId || t.posX == null || t.posY == null) return null;
  const shape = (t.shape === "ROUND" || t.shape === "SQUARE" ? t.shape : "RECT") as TableShape;
  const fallback = defaultSize(shape, t.capacity || 2);
  return {
    tableId: t.id,
    x: t.posX,
    y: t.posY,
    width: t.width ?? fallback.width,
    height: t.height ?? fallback.height,
    rotation: t.rotation ?? 0,
    shape,
    capacity: t.capacity || 1,
  };
}

/** Seat centres (relative to the table's top-left, before rotation), spread evenly around the outline. */
export function seatPositions(p: Pick<Placed, "width" | "height" | "shape" | "capacity">): { x: number; y: number }[] {
  const n = Math.max(0, Math.min(p.capacity, 30));
  const out: { x: number; y: number }[] = [];
  if (n === 0) return out;
  const off = SEAT_R + SEAT_GAP;
  if (p.shape === "ROUND") {
    const rx = p.width / 2 + off;
    const ry = p.height / 2 + off;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n - Math.PI / 2;
      out.push({ x: p.width / 2 + rx * Math.cos(a), y: p.height / 2 + ry * Math.sin(a) });
    }
    return out;
  }
  // Rectangle: walk the outline offset outwards.
  const w = p.width;
  const h = p.height;
  const perimeter = 2 * (w + h);
  const step = perimeter / n;
  for (let i = 0; i < n; i++) {
    let d = step * (i + 0.5);
    let x: number;
    let y: number;
    if (d < w) { x = d; y = -off; }
    else if ((d -= w) < h) { x = w + off; y = d; }
    else if ((d -= h) < w) { x = w - d; y = h + off; }
    else { d -= w; x = -off; y = h - d; }
    out.push({ x, y });
  }
  return out;
}

export type TableTone = { fill: string; stroke: string; text: string };

/** A table drawn with its seats; the label stays upright whatever the rotation. */
export function TableGlyph({
  p, code, name, tone, selected, dashed, showName = true, sub,
}: {
  p: Placed;
  code: string;
  name?: string;
  tone: TableTone;
  selected?: boolean;
  dashed?: boolean;
  showName?: boolean;
  /** second line under the code; defaults to "N seats" when a name is given */
  sub?: string;
}) {
  const cx = p.width / 2;
  const cy = p.height / 2;
  const seats = seatPositions(p);
  const subText = sub ?? (showName && name ? `${p.capacity} seats` : null);
  return (
    <g transform={`translate(${p.x} ${p.y})`}>
      <g transform={`rotate(${p.rotation} ${cx} ${cy})`}>
        {seats.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={SEAT_R} fill={tone.fill} stroke={tone.stroke} strokeWidth={1.5} opacity={0.75} />
        ))}
        {p.shape === "ROUND" ? (
          <ellipse cx={cx} cy={cy} rx={p.width / 2} ry={p.height / 2} fill={tone.fill} stroke={selected ? "var(--primary)" : tone.stroke} strokeWidth={selected ? 3.5 : 2.5} strokeDasharray={dashed ? "8 6" : undefined} />
        ) : (
          <rect x={0} y={0} width={p.width} height={p.height} rx={p.shape === "SQUARE" ? 10 : 12} fill={tone.fill} stroke={selected ? "var(--primary)" : tone.stroke} strokeWidth={selected ? 3.5 : 2.5} strokeDasharray={dashed ? "8 6" : undefined} />
        )}
        <g transform={`rotate(${-p.rotation} ${cx} ${cy})`} style={{ pointerEvents: "none" }}>
          <text x={cx} y={subText ? cy - 4 : cy + 5} textAnchor="middle" fontSize={16} fontWeight={800} fill={tone.text}>{code}</text>
          {subText ? <text x={cx} y={cy + 14} textAnchor="middle" fontSize={12} fontWeight={600} fill={tone.text} opacity={0.85}>{subText}</text> : null}
        </g>
      </g>
    </g>
  );
}

export const IDLE_TONE: TableTone = { fill: "rgba(75,112,245,0.14)", stroke: "#4B70F5", text: "var(--text-primary)" };
export const INACTIVE_TONE: TableTone = { fill: "rgba(148,163,184,0.12)", stroke: "#94a3b8", text: "var(--text-tertiary)" };

export function PlanBackdrop({ floor, children, svgRef, zoom, ...rest }: {
  floor: Pick<FloorResponse, "width" | "height">;
  children: React.ReactNode;
  svgRef?: React.Ref<SVGSVGElement>;
  zoom: number;
} & React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      ref={svgRef}
      width={floor.width * zoom}
      height={floor.height * zoom}
      viewBox={`0 0 ${floor.width} ${floor.height}`}
      style={{ display: "block", background: "var(--bg-secondary)", borderRadius: 12, border: "1px solid var(--component-border)", touchAction: "none", userSelect: "none" }}
      {...rest}
    >
      <defs>
        <pattern id="fp-grid-minor" width={GRID * 5} height={GRID * 5} patternUnits="userSpaceOnUse">
          <path d={`M ${GRID * 5} 0 L 0 0 0 ${GRID * 5}`} fill="none" stroke="var(--component-border)" strokeWidth={1} opacity={0.7} />
        </pattern>
      </defs>
      <rect width={floor.width} height={floor.height} fill="url(#fp-grid-minor)" />
      {children}
    </svg>
  );
}

export function WallLines({ walls, selectedId, interactive, onPick }: {
  walls: Wall[];
  selectedId?: string | null;
  interactive?: boolean;
  onPick?: (id: string, e: React.PointerEvent) => void;
}) {
  return (
    <g>
      {walls.map((w) => (
        <g key={w.id}>
          <line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke={selectedId === w.id ? "var(--primary)" : "var(--text-secondary)"} strokeWidth={selectedId === w.id ? 10 : 8} strokeLinecap="round" />
          {interactive ? (
            <line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="transparent" strokeWidth={22} strokeLinecap="round" style={{ cursor: "pointer" }} onPointerDown={(e) => onPick?.(w.id, e)} />
          ) : null}
        </g>
      ))}
    </g>
  );
}
