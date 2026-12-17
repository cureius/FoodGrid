"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createFloor, createTable, deleteFloor, listFloors, listTables, saveFloorLayout, updateFloor,
  type FloorResponse, type TableShape,
} from "@/lib/api/clientAdmin";
import { dialog } from "@/lib/dialog";
import {
  GRID, IDLE_TONE, INACTIVE_TONE, PlanBackdrop, TableGlyph, WallLines, clamp, defaultSize, parseWalls,
  placedFromTable, serializeLayout, snap, uid, type PlanTable, type Placed, type Wall,
} from "./FloorPlanShared";
import { usePanZoom } from "./usePanZoom";

type Tool = "select" | "wall" | "hand";
type Selection = { kind: "table"; id: string } | { kind: "wall"; id: string } | null;
type Draft = { walls: Wall[]; placed: Placed[] };
type Drag =
  | { kind: "table"; id: string; dx: number; dy: number; moved: boolean; before: Draft }
  | { kind: "resize"; id: string; moved: boolean; before: Draft }
  | { kind: "wallEnd"; id: string; end: 1 | 2; moved: boolean; before: Draft }
  | { kind: "draw"; start: { x: number; y: number }; end: { x: number; y: number } };

const SIZE_PRESETS = [
  { label: "Small · 1000 × 700", w: 1000, h: 700 },
  { label: "Medium · 1200 × 800", w: 1200, h: 800 },
  { label: "Large · 1600 × 1000", w: 1600, h: 1000 },
  { label: "Extra large · 2000 × 1200", w: 2000, h: 1200 },
];

const btn: React.CSSProperties = {
  padding: "8px 12px", borderRadius: 10, border: "1px solid var(--component-border)", background: "var(--bg-surface)",
  color: "var(--text-primary)", fontWeight: 700, fontSize: 13, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6,
};
const btnPrimary: React.CSSProperties = { ...btn, background: "var(--primary)", color: "#fff", border: "1px solid var(--primary)" };
const field: React.CSSProperties = {
  padding: "8px 10px", borderRadius: 8, border: "1px solid var(--component-border)", background: "var(--bg-secondary)",
  color: "var(--text-primary)", fontSize: 13, width: "100%", boxSizing: "border-box",
};
const label: React.CSSProperties = { fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.5px", color: "var(--text-tertiary)", marginBottom: 6 };

export default function FloorPlanEditor({ outletId, outletName, onClose, onSaved }: {
  outletId: string;
  outletName?: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [floors, setFloors] = useState<FloorResponse[]>([]);
  const [tables, setTables] = useState<PlanTable[]>([]);
  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const [draft, setDraft] = useState<Draft>({ walls: [], placed: [] });
  const [baseline, setBaseline] = useState("");
  const [history, setHistory] = useState<Draft[]>([]);
  const [tool, setTool] = useState<Tool>("select");
  const [selection, setSelection] = useState<Selection>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);

  const [newFloorName, setNewFloorName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newTable, setNewTable] = useState({ code: "", name: "", seats: 4, shape: "SQUARE" as TableShape });
  const [creatingTable, setCreatingTable] = useState(false);

  const svgRef = useRef<SVGSVGElement>(null);

  const floor = useMemo(() => floors.find((f) => f.id === activeFloorId) ?? null, [floors, activeFloorId]);
  const pz = usePanZoom(floor ? { w: floor.width, h: floor.height } : null, activeFloorId);
  const zoom = pz.view.zoom;
  const dirty = useMemo(() => JSON.stringify(draft) !== baseline, [draft, baseline]);
  const tableById = useMemo(() => new Map(tables.map((t) => [t.id, t])), [tables]);

  // ───────────── load ─────────────
  const loadDraftFor = useCallback((f: FloorResponse | null, allTables: PlanTable[]) => {
    const next: Draft = {
      walls: f ? parseWalls(f.layoutJson) : [],
      placed: f ? allTables.map(placedFromTable).filter((p): p is Placed => !!p && allTables.find((t) => t.id === p.tableId)?.floorId === f.id) : [],
    };
    setDraft(next);
    setBaseline(JSON.stringify(next));
    setHistory([]);
    setSelection(null);
    setDrag(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [fl, tb] = await Promise.all([listFloors(outletId), listTables(outletId)]);
        if (cancelled) return;
        setFloors(fl);
        setTables(tb);
        const first = fl[0] ?? null;
        setActiveFloorId(first?.id ?? null);
        loadDraftFor(first, tb);
      } catch (e: any) {
        if (!cancelled) setLoadError(e?.message || "Failed to load the floor plan");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [outletId, loadDraftFor]);

  // ───────────── draft helpers ─────────────
  const commit = useCallback((next: Draft, before?: Draft) => {
    setHistory((h) => [...h.slice(-49), before ?? draft]);
    setDraft(next);
  }, [draft]);

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      setDraft(h[h.length - 1]);
      setSelection(null);
      return h.slice(0, -1);
    });
  }, []);

  const toLogical = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = svg.getScreenCTM();
    const r = m ? pt.matrixTransform(m.inverse()) : pt;
    return { x: r.x, y: r.y };
  };

  const placedOf = (id: string) => draft.placed.find((p) => p.tableId === id);
  const selectedPlaced = selection?.kind === "table" ? placedOf(selection.id) : undefined;
  const selectedWall = selection?.kind === "wall" ? draft.walls.find((w) => w.id === selection.id) : undefined;
  const unplaced = tables.filter((t) => !draft.placed.some((p) => p.tableId === t.id) && !(t.floorId && t.floorId !== activeFloorId));
  const onOtherFloors = tables.filter((t) => t.floorId && t.floorId !== activeFloorId && !draft.placed.some((p) => p.tableId === t.id));

  const patchPlaced = (id: string, patch: Partial<Placed>) =>
    commit({ ...draft, placed: draft.placed.map((p) => (p.tableId === id ? { ...p, ...patch } : p)) });

  const placeTable = (t: PlanTable, at?: { x: number; y: number }) => {
    if (!floor) return;
    const shape: TableShape = t.shape === "ROUND" || t.shape === "SQUARE" ? t.shape : "RECT";
    const cap = t.capacity || 2;
    const size = defaultSize(shape, cap);
    const centre = pz.visibleCentre();
    const cx = at?.x ?? centre.x;
    const cy = at?.y ?? centre.y;
    const p: Placed = {
      tableId: t.id,
      x: clamp(snap(cx - size.width / 2 + (draft.placed.length % 5) * 20), 0, floor.width - size.width),
      y: clamp(snap(cy - size.height / 2 + (draft.placed.length % 5) * 20), 0, floor.height - size.height),
      ...size, rotation: 0, shape, capacity: cap,
    };
    commit({ ...draft, placed: [...draft.placed, p] });
    setSelection({ kind: "table", id: t.id });
    setTool("select");
  };

  const unplaceSelected = () => {
    if (selection?.kind === "table") commit({ ...draft, placed: draft.placed.filter((p) => p.tableId !== selection.id) });
    else if (selection?.kind === "wall") commit({ ...draft, walls: draft.walls.filter((w) => w.id !== selection.id) });
    setSelection(null);
  };

  // ───────────── pointer interaction ─────────────
  const onBackgroundDown = (e: React.PointerEvent) => {
    if (!floor) return;
    const pt = toLogical(e);
    if (tool === "wall") {
      const s = { x: clamp(snap(pt.x), 0, floor.width), y: clamp(snap(pt.y), 0, floor.height) };
      svgRef.current?.setPointerCapture(e.pointerId);
      setDrag({ kind: "draw", start: s, end: s });
    } else {
      // Select tool: dragging empty floor pans the view; a plain click clears the selection.
      pz.startPan(e, () => setSelection(null));
    }
  };

  const onTableDown = (e: React.PointerEvent, id: string) => {
    if (tool !== "select") return;
    e.stopPropagation();
    const p = placedOf(id);
    if (!p) return;
    const pt = toLogical(e);
    svgRef.current?.setPointerCapture(e.pointerId);
    setSelection({ kind: "table", id });
    setDrag({ kind: "table", id, dx: pt.x - p.x, dy: pt.y - p.y, moved: false, before: draft });
  };

  const onResizeDown = (e: React.PointerEvent, id: string) => {
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    setDrag({ kind: "resize", id, moved: false, before: draft });
  };

  const onWallEndDown = (e: React.PointerEvent, id: string, end: 1 | 2) => {
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    setDrag({ kind: "wallEnd", id, end, moved: false, before: draft });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag || !floor) return;
    const pt = toLogical(e);
    if (drag.kind === "draw") {
      let ex = clamp(snap(pt.x), 0, floor.width);
      let ey = clamp(snap(pt.y), 0, floor.height);
      if (!e.altKey) {
        const dx = Math.abs(ex - drag.start.x);
        const dy = Math.abs(ey - drag.start.y);
        if (dy < dx * 0.15) ey = drag.start.y;
        else if (dx < dy * 0.15) ex = drag.start.x;
      }
      setDrag({ ...drag, end: { x: ex, y: ey } });
    } else if (drag.kind === "table") {
      const p = placedOf(drag.id);
      if (!p) return;
      const nx = clamp(snap(pt.x - drag.dx), 0, floor.width - p.width);
      const ny = clamp(snap(pt.y - drag.dy), 0, floor.height - p.height);
      if (nx === p.x && ny === p.y) return;
      if (!drag.moved) setDrag({ ...drag, moved: true });
      setDraft((d) => ({ ...d, placed: d.placed.map((q) => (q.tableId === drag.id ? { ...q, x: nx, y: ny } : q)) }));
    } else if (drag.kind === "resize") {
      const p = placedOf(drag.id);
      if (!p) return;
      let w = clamp(snap(pt.x - p.x), 40, 400);
      let h = clamp(snap(pt.y - p.y), 40, 400);
      if (p.shape !== "RECT") { const d = Math.max(w, h); w = d; h = d; }
      if (w === p.width && h === p.height) return;
      if (!drag.moved) setDrag({ ...drag, moved: true });
      setDraft((d) => ({ ...d, placed: d.placed.map((q) => (q.tableId === drag.id ? { ...q, width: w, height: h } : q)) }));
    } else if (drag.kind === "wallEnd") {
      const x = clamp(snap(pt.x), 0, floor.width);
      const y = clamp(snap(pt.y), 0, floor.height);
      if (!drag.moved) setDrag({ ...drag, moved: true });
      setDraft((d) => ({
        ...d,
        walls: d.walls.map((w) => (w.id === drag.id ? (drag.end === 1 ? { ...w, x1: x, y1: y } : { ...w, x2: x, y2: y }) : w)),
      }));
    }
  };

  const onUp = () => {
    if (!drag) return;
    if (drag.kind === "draw") {
      const len = Math.hypot(drag.end.x - drag.start.x, drag.end.y - drag.start.y);
      if (len >= GRID * 2) {
        const w: Wall = { id: uid(), x1: drag.start.x, y1: drag.start.y, x2: drag.end.x, y2: drag.end.y };
        commit({ ...draft, walls: [...draft.walls, w] });
      }
    } else if (drag.moved) {
      setHistory((h) => [...h.slice(-49), drag.before]);
    }
    setDrag(null);
  };

  // drag a table in from the palette
  const onDropFromPalette = (e: React.DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/table-id");
    const t = id ? tableById.get(id) : undefined;
    if (t && floor) placeTable(t, toLogical(e));
  };

  // ───────────── keyboard ─────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
      if (e.key === "Delete" || e.key === "Backspace") { if (selection) { e.preventDefault(); unplaceSelected(); } return; }
      if (e.key === "Escape") { if (drag) setDrag(null); else if (selection) setSelection(null); else if (tool === "wall") setTool("select"); return; }
      if (e.key.toLowerCase() === "v") setTool("select");
      if (e.key.toLowerCase() === "w") setTool("wall");
      if (e.key.toLowerCase() === "h") setTool("hand");
      if (e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey) pz.fit();
      if ((e.key === "=" || e.key === "+") && !e.metaKey && !e.ctrlKey) pz.zoomTo(pz.view.zoom * 1.2);
      if (e.key === "-" && !e.metaKey && !e.ctrlKey) pz.zoomTo(pz.view.zoom / 1.2);
      if (e.key === "0" && !e.metaKey && !e.ctrlKey) pz.zoomTo(1);
      if (selectedPlaced && floor && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? GRID * 5 : GRID;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        patchPlaced(selectedPlaced.tableId, {
          x: clamp(selectedPlaced.x + dx, 0, floor.width - selectedPlaced.width),
          y: clamp(selectedPlaced.y + dy, 0, floor.height - selectedPlaced.height),
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Hold Space to pan with any tool (like Figma).
  useEffect(() => {
    const isTyping = (t: EventTarget | null) => ["INPUT", "SELECT", "TEXTAREA"].includes((t as HTMLElement)?.tagName);
    const down = (e: KeyboardEvent) => { if (e.code === "Space" && !isTyping(e.target)) { e.preventDefault(); setSpaceDown(true); } };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setSpaceDown(false); };
    const blur = () => setSpaceDown(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, []);

  // ───────────── actions ─────────────
  const requestSwitch = async (f: FloorResponse | null) => {
    if (dirty && !(await dialog.confirm("You have unsaved changes on this floor. Discard them and switch?", { title: "Unsaved changes", confirmText: "Discard & switch", destructive: true }))) return;
    setActiveFloorId(f?.id ?? null);
    loadDraftFor(f, tables);
  };

  const requestClose = async () => {
    if (dirty && !(await dialog.confirm("You have unsaved changes. Close the editor and lose them?", { title: "Unsaved changes", confirmText: "Close without saving", destructive: true }))) return;
    onClose();
  };

  const save = async () => {
    if (!floor || saving) return;
    try {
      setSaving(true);
      const res = await saveFloorLayout(outletId, floor.id, {
        layoutJson: serializeLayout(draft.walls),
        width: floor.width,
        height: floor.height,
        tables: draft.placed.map((p) => ({
          tableId: p.tableId, floorId: floor.id, x: p.x, y: p.y, width: p.width, height: p.height,
          rotation: p.rotation, shape: p.shape, capacity: p.capacity,
        })),
      });
      setTables(res);
      setFloors((fs) => fs.map((f) => (f.id === floor.id ? { ...f, layoutJson: serializeLayout(draft.walls) } : f)));
      setBaseline(JSON.stringify(draft));
      setSavedAt(Date.now());
      onSaved?.();
    } catch (e: any) {
      dialog.alert(e?.message || "Failed to save the floor plan", { variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  const addFloor = async () => {
    const name = newFloorName.trim() || (floors.length === 0 ? "Ground floor" : `Floor ${floors.length + 1}`);
    try {
      const f = await createFloor(outletId, { name });
      setFloors((fs) => [...fs, f]);
      setNewFloorName("");
      setActiveFloorId(f.id);
      loadDraftFor(f, tables);
    } catch (e: any) {
      dialog.alert(e?.message || "Failed to create the floor", { variant: "error" });
    }
  };

  const renameFloor = async (f: FloorResponse, name: string) => {
    setRenaming(null);
    const n = name.trim();
    if (!n || n === f.name) return;
    try {
      const upd = await updateFloor(outletId, f.id, { name: n, width: f.width, height: f.height });
      setFloors((fs) => fs.map((x) => (x.id === f.id ? { ...x, name: upd.name } : x)));
    } catch (e: any) {
      dialog.alert(e?.message || "Failed to rename the floor", { variant: "error" });
    }
  };

  const removeFloor = async () => {
    if (!floor) return;
    if (!(await dialog.confirm(`Delete "${floor.name}"? Its drawing is removed and its tables go back to unplaced. The tables themselves are kept.`, { title: "Delete floor", confirmText: "Delete floor", destructive: true }))) return;
    try {
      await deleteFloor(outletId, floor.id);
      const remaining = floors.filter((f) => f.id !== floor.id);
      const tb = await listTables(outletId);
      setTables(tb);
      setFloors(remaining);
      setActiveFloorId(remaining[0]?.id ?? null);
      loadDraftFor(remaining[0] ?? null, tb);
      onSaved?.();
    } catch (e: any) {
      dialog.alert(e?.message || "Failed to delete the floor", { variant: "error" });
    }
  };

  const changeSize = async (w: number, h: number) => {
    if (!floor) return;
    try {
      const upd = await updateFloor(outletId, floor.id, { name: floor.name, width: w, height: h });
      setFloors((fs) => fs.map((f) => (f.id === floor.id ? { ...f, width: upd.width, height: upd.height } : f)));
    } catch (e: any) {
      dialog.alert(e?.message || "Failed to resize the floor", { variant: "error" });
    }
  };

  const suggestCode = () => {
    let n = tables.length + 1;
    while (tables.some((t) => t.tableCode.toLowerCase() === `t${n}`)) n++;
    return `T${n}`;
  };

  const addNewTable = async () => {
    const code = (newTable.code.trim() || suggestCode());
    if (tables.some((t) => t.tableCode.toLowerCase() === code.toLowerCase())) {
      dialog.alert(`A table with code ${code} already exists.`, { variant: "warning" });
      return;
    }
    try {
      setCreatingTable(true);
      const created = await createTable(outletId, {
        tableCode: code, displayName: newTable.name.trim() || `Table ${code}`, capacity: newTable.seats, status: "ACTIVE",
      });
      const t: PlanTable = { ...created, shape: newTable.shape, floorId: null };
      setTables((ts) => [...ts, t]);
      setNewTable({ code: "", name: "", seats: newTable.seats, shape: newTable.shape });
      placeTable(t);
    } catch (e: any) {
      dialog.alert(e?.message || "Failed to create the table", { variant: "error" });
    } finally {
      setCreatingTable(false);
    }
  };

  // ───────────── render ─────────────
  const stepper = (value: number, onChange: (n: number) => void, min = 1, max = 30) => (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <button type="button" style={{ ...btn, padding: "6px 12px" }} onClick={() => onChange(clamp(value - 1, min, max))} aria-label="Fewer">−</button>
      <div style={{ minWidth: 36, textAlign: "center", fontWeight: 800, fontSize: 16 }}>{value}</div>
      <button type="button" style={{ ...btn, padding: "6px 12px" }} onClick={() => onChange(clamp(value + 1, min, max))} aria-label="More">+</button>
    </div>
  );

  const totalSeats = draft.placed.reduce((s, p) => s + p.capacity, 0);

  return (
    <div role="dialog" aria-modal="true" aria-label="Floor plan editor" style={{ position: "fixed", inset: 0, zIndex: 9000, background: "var(--bg-primary, var(--bg-secondary))", color: "var(--text-primary)", display: "flex", flexDirection: "column" }}>
      <style>{`
        [aria-label="Floor plan editor"] button:disabled { opacity: 0.45; cursor: not-allowed; }
      `}</style>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", borderBottom: "1px solid var(--component-border)", background: "var(--bg-surface)", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 16 }}>Floor plan</div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{outletName ?? "Outlet"} · {draft.placed.length} tables · {totalSeats} seats on this floor</div>
        </div>
        <div style={{ flex: 1 }} />
        {savedAt && !dirty ? <span style={{ fontSize: 12, color: "var(--success)", fontWeight: 700 }}>Saved ✓</span> : null}
        {dirty ? <span style={{ fontSize: 12, color: "var(--warning)", fontWeight: 700 }}>Unsaved changes</span> : null}
        <button type="button" style={btn} onClick={undo} disabled={history.length === 0} title="Undo (Ctrl/⌘ + Z)">↶ Undo</button>
        <button type="button" style={btnPrimary} onClick={save} disabled={!floor || !dirty || saving}>{saving ? "Saving…" : "Save"}</button>
        <button type="button" style={btn} onClick={requestClose}>Close</button>
      </div>

      {loading ? (
        <div style={{ padding: 40, textAlign: "center", color: "var(--text-secondary)" }}>Loading floor plan…</div>
      ) : loadError ? (
        <div style={{ padding: 40, textAlign: "center", color: "var(--danger)" }}>{loadError}</div>
      ) : (
        <>
          {/* Floor tabs */}
          <div style={{ display: "flex", gap: 8, padding: "10px 16px", alignItems: "center", flexWrap: "wrap", borderBottom: "1px solid var(--component-border)" }}>
            {floors.map((f) => (
              renaming === f.id ? (
                <input key={f.id} autoFocus defaultValue={f.name} style={{ ...field, width: 160 }} onBlur={(e) => renameFloor(f, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} />
              ) : (
                <button key={f.id} type="button" onClick={() => f.id !== activeFloorId && requestSwitch(f)} onDoubleClick={() => f.id === activeFloorId && setRenaming(f.id)} title="Double-click to rename"
                  style={{ ...btn, background: f.id === activeFloorId ? "var(--primary)" : "var(--bg-surface)", color: f.id === activeFloorId ? "#fff" : "var(--text-primary)", borderColor: f.id === activeFloorId ? "var(--primary)" : "var(--component-border)" }}>
                  {f.name}
                </button>
              )
            ))}
            <input style={{ ...field, width: 170 }} placeholder={floors.length === 0 ? "Ground floor" : "New floor name"} value={newFloorName} onChange={(e) => setNewFloorName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addFloor()} />
            <button type="button" style={btn} onClick={addFloor}>+ Add floor</button>
            <div style={{ flex: 1 }} />
            {floor ? (
              <>
                <select style={{ ...field, width: 200 }} value={`${floor.width}x${floor.height}`} onChange={(e) => { const [w, h] = e.target.value.split("x").map(Number); changeSize(w, h); }} aria-label="Floor size">
                  {!SIZE_PRESETS.some((p) => p.w === floor.width && p.h === floor.height) && <option value={`${floor.width}x${floor.height}`}>{floor.width} × {floor.height}</option>}
                  {SIZE_PRESETS.map((p) => <option key={p.label} value={`${p.w}x${p.h}`}>{p.label}</option>)}
                </select>
                <button type="button" style={{ ...btn, color: "var(--danger)" }} onClick={removeFloor}>Delete floor</button>
              </>
            ) : null}
          </div>

          {!floor ? (
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center" }}>
              <div style={{ maxWidth: 420 }}>
                <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 8 }}>Draw your first floor</div>
                <p style={{ color: "var(--text-secondary)", lineHeight: 1.5, marginBottom: 16 }}>Add a floor, sketch its walls, then drag your tables in and set how many people each one seats. Your existing tables are waiting on the left.</p>
                <button type="button" style={btnPrimary} onClick={addFloor}>Create “{newFloorName.trim() || "Ground floor"}”</button>
              </div>
            </div>
          ) : (
            <div style={{ flex: 1, display: "flex", minHeight: 0, flexWrap: "wrap" }}>
              {/* Palette */}
              <aside style={{ width: 260, maxWidth: "100%", flexShrink: 0, borderRight: "1px solid var(--component-border)", padding: 14, overflowY: "auto", background: "var(--bg-surface)" }}>
                <div style={label}>Tools</div>
                <div style={{ display: "flex", gap: 8, marginBottom: 6 }}>
                  <button type="button" style={{ ...btn, flex: 1, justifyContent: "center", background: tool === "select" ? "var(--primary)" : "var(--bg-surface)", color: tool === "select" ? "#fff" : "var(--text-primary)" }} onClick={() => setTool("select")}>Select <kbd style={{ opacity: 0.6, fontSize: 10 }}>V</kbd></button>
                  <button type="button" style={{ ...btn, flex: 1, justifyContent: "center", background: tool === "wall" ? "var(--primary)" : "var(--bg-surface)", color: tool === "wall" ? "#fff" : "var(--text-primary)" }} onClick={() => setTool("wall")}>Wall <kbd style={{ opacity: 0.6, fontSize: 10 }}>W</kbd></button>
                  <button type="button" style={{ ...btn, flex: 1, justifyContent: "center", background: tool === "hand" ? "var(--primary)" : "var(--bg-surface)", color: tool === "hand" ? "#fff" : "var(--text-primary)" }} onClick={() => setTool("hand")}>Hand <kbd style={{ opacity: 0.6, fontSize: 10 }}>H</kbd></button>
                </div>
                <div style={{ fontSize: 11, color: "var(--text-tertiary)", marginBottom: 16, lineHeight: 1.4 }}>
                  {tool === "wall" ? "Click and drag to draw a wall. Hold Alt for any angle." : tool === "hand" ? "Drag to move around the floor." : "Drag tables to move them. Drag empty floor to pan. Select a wall or table and press Delete to remove it."}
                </div>

                <div style={label}>Tables to place ({unplaced.length})</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
                  {unplaced.length === 0 ? <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>All tables are on this floor. Add a new one below.</div> : null}
                  {unplaced.map((t) => (
                    <div key={t.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/table-id", t.id)}
                      style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", border: "1px solid var(--component-border)", borderRadius: 10, background: "var(--bg-secondary)", cursor: "grab" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: 13 }}>{t.tableCode} <span style={{ fontWeight: 600, color: "var(--text-secondary)" }}>· {t.displayName}</span></div>
                        <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>{t.capacity} seats</div>
                      </div>
                      <button type="button" style={{ ...btn, padding: "5px 10px" }} onClick={() => placeTable(t)}>Place</button>
                    </div>
                  ))}
                </div>
                {onOtherFloors.length > 0 ? (
                  <div style={{ fontSize: 11, color: "var(--text-tertiary)", marginBottom: 12 }}>
                    On other floors: {onOtherFloors.map((t) => `${t.tableCode} (${floors.find((f) => f.id === t.floorId)?.name ?? "?"})`).join(", ")}
                  </div>
                ) : null}

                <div style={{ ...label, marginTop: 10 }}>Add a new table</div>
                <div style={{ display: "grid", gap: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <input style={field} placeholder={suggestCode()} value={newTable.code} onChange={(e) => setNewTable({ ...newTable, code: e.target.value })} aria-label="Table code" />
                    <input style={field} placeholder="Name (optional)" value={newTable.name} onChange={(e) => setNewTable({ ...newTable, name: e.target.value })} aria-label="Table name" />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 12, color: "var(--text-secondary)", fontWeight: 700 }}>Seats</span>
                    {stepper(newTable.seats, (n) => setNewTable({ ...newTable, seats: n }))}
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    {(["SQUARE", "RECT", "ROUND"] as TableShape[]).map((s) => (
                      <button key={s} type="button" onClick={() => setNewTable({ ...newTable, shape: s })} style={{ ...btn, flex: 1, justifyContent: "center", padding: "6px 4px", background: newTable.shape === s ? "var(--primary)" : "var(--bg-surface)", color: newTable.shape === s ? "#fff" : "var(--text-primary)" }}>
                        {s === "SQUARE" ? "Square" : s === "RECT" ? "Long" : "Round"}
                      </button>
                    ))}
                  </div>
                  <button type="button" style={btnPrimary} onClick={addNewTable} disabled={creatingTable}>{creatingTable ? "Adding…" : "+ Add & place"}</button>
                </div>
              </aside>

              {/* Canvas */}
              <main style={{ flex: 1, minWidth: 320, display: "flex", flexDirection: "column", minHeight: 0 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 16px", flexWrap: "wrap" }}>
                  <button type="button" style={btn} onClick={() => pz.zoomTo(pz.view.zoom / 1.2)} aria-label="Zoom out">−</button>
                  <button type="button" style={{ ...btn, minWidth: 64, justifyContent: "center" }} onClick={() => pz.zoomTo(1)} title="Reset to 100%">{Math.round(zoom * 100)}%</button>
                  <button type="button" style={btn} onClick={() => pz.zoomTo(pz.view.zoom * 1.2)} aria-label="Zoom in">+</button>
                  <button type="button" style={btn} onClick={pz.fit} title="Fit the whole floor (F)">Fit</button>
                  <span style={{ fontSize: 11, color: "var(--text-tertiary)", marginLeft: 6 }}>Scroll to pan · Ctrl/⌘ + scroll or pinch to zoom · hold Space and drag to move around</span>
                </div>
                <div
                  ref={pz.ref}
                  style={{ flex: 1, position: "relative", overflow: "hidden", background: "var(--bg-tertiary)", borderTop: "1px solid var(--component-border)", cursor: pz.panning ? "grabbing" : spaceDown || tool === "hand" ? "grab" : "default", touchAction: "none" }}
                  onPointerDownCapture={(e) => {
                    // Space held, middle mouse or Hand tool: pan no matter what is under the pointer.
                    if (e.button === 1 || spaceDown || tool === "hand") { e.preventDefault(); e.stopPropagation(); pz.startPan(e); }
                  }}
                  onPointerDown={(e) => { if (e.target === e.currentTarget) pz.startPan(e, () => setSelection(null)); }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={onDropFromPalette}
                >
                  <div style={{ position: "absolute", left: 0, top: 0, transform: `translate(${pz.view.x}px, ${pz.view.y}px)`, transformOrigin: "0 0", willChange: "transform" }}>
                    <PlanBackdrop floor={floor} zoom={zoom} svgRef={svgRef}
                      onPointerDown={onBackgroundDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                      style={{ display: "block", background: "var(--bg-secondary)", borderRadius: 4, boxShadow: "var(--shadow-lg)", border: "1px solid var(--component-border)", touchAction: "none", userSelect: "none", cursor: tool === "wall" && !spaceDown ? "crosshair" : "inherit" }}>
                      <WallLines walls={draft.walls} selectedId={selection?.kind === "wall" ? selection.id : null} interactive={tool === "select"}
                        onPick={(id, e) => { e.stopPropagation(); setSelection({ kind: "wall", id }); }} />
                      {drag?.kind === "draw" ? <line x1={drag.start.x} y1={drag.start.y} x2={drag.end.x} y2={drag.end.y} stroke="var(--primary)" strokeWidth={8} strokeLinecap="round" opacity={0.6} /> : null}
                      {drag?.kind === "draw" ? (
                        <text x={(drag.start.x + drag.end.x) / 2 + 8} y={(drag.start.y + drag.end.y) / 2 - 8} fontSize={14} fontWeight={700} fill="var(--primary)">
                          {Math.round(Math.hypot(drag.end.x - drag.start.x, drag.end.y - drag.start.y))}
                        </text>
                      ) : null}

                      {draft.placed.map((p) => {
                        const t = tableById.get(p.tableId);
                        if (!t) return null;
                        const isSel = selection?.kind === "table" && selection.id === p.tableId;
                        return (
                          <g key={p.tableId} style={{ cursor: tool === "select" ? "move" : "inherit" }} onPointerDown={(e) => onTableDown(e, p.tableId)}>
                            <TableGlyph p={p} code={t.tableCode} name={t.displayName} tone={t.status === "INACTIVE" ? INACTIVE_TONE : IDLE_TONE} selected={isSel} dashed={t.status === "INACTIVE"} />
                          </g>
                        );
                      })}

                      {selectedPlaced ? (
                        <rect x={selectedPlaced.x + selectedPlaced.width - 7} y={selectedPlaced.y + selectedPlaced.height - 7} width={16} height={16} rx={4} fill="var(--primary)" stroke="#fff" strokeWidth={2} style={{ cursor: "nwse-resize" }} onPointerDown={(e) => onResizeDown(e, selectedPlaced.tableId)} />
                      ) : null}
                      {selectedWall ? (
                        <>
                          <circle cx={selectedWall.x1} cy={selectedWall.y1} r={10} fill="var(--primary)" stroke="#fff" strokeWidth={2} style={{ cursor: "grab" }} onPointerDown={(e) => onWallEndDown(e, selectedWall.id, 1)} />
                          <circle cx={selectedWall.x2} cy={selectedWall.y2} r={10} fill="var(--primary)" stroke="#fff" strokeWidth={2} style={{ cursor: "grab" }} onPointerDown={(e) => onWallEndDown(e, selectedWall.id, 2)} />
                        </>
                      ) : null}
                    </PlanBackdrop>
                  </div>
                </div>
              </main>

              {/* Inspector */}
              <aside style={{ width: 250, maxWidth: "100%", flexShrink: 0, borderLeft: "1px solid var(--component-border)", padding: 14, overflowY: "auto", background: "var(--bg-surface)" }}>
                {selectedPlaced && selection?.kind === "table" ? (() => {
                  const t = tableById.get(selectedPlaced.tableId);
                  return (
                    <div style={{ display: "grid", gap: 14 }}>
                      <div>
                        <div style={label}>Table</div>
                        <div style={{ fontWeight: 800, fontSize: 18 }}>{t?.tableCode}</div>
                        <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{t?.displayName}</div>
                      </div>
                      <div>
                        <div style={label}>Seats</div>
                        {stepper(selectedPlaced.capacity, (n) => patchPlaced(selectedPlaced.tableId, { capacity: n }))}
                      </div>
                      <div>
                        <div style={label}>Shape</div>
                        <div style={{ display: "flex", gap: 6 }}>
                          {(["SQUARE", "RECT", "ROUND"] as TableShape[]).map((s) => (
                            <button key={s} type="button" style={{ ...btn, flex: 1, justifyContent: "center", padding: "6px 4px", background: selectedPlaced.shape === s ? "var(--primary)" : "var(--bg-surface)", color: selectedPlaced.shape === s ? "#fff" : "var(--text-primary)" }}
                              onClick={() => {
                                const sz = s === "RECT" ? { width: selectedPlaced.width, height: Math.min(selectedPlaced.height, selectedPlaced.width) } : (() => { const d = Math.max(selectedPlaced.width, selectedPlaced.height); return { width: d, height: d }; })();
                                patchPlaced(selectedPlaced.tableId, { shape: s, ...sz });
                              }}>
                              {s === "SQUARE" ? "Square" : s === "RECT" ? "Long" : "Round"}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        <div>
                          <div style={label}>Width</div>
                          <input type="number" style={field} value={selectedPlaced.width} min={40} max={400} step={10}
                            onChange={(e) => { const w = clamp(Number(e.target.value) || 40, 40, 400); patchPlaced(selectedPlaced.tableId, selectedPlaced.shape === "RECT" ? { width: w } : { width: w, height: w }); }} />
                        </div>
                        <div>
                          <div style={label}>Depth</div>
                          <input type="number" style={field} value={selectedPlaced.height} min={40} max={400} step={10} disabled={selectedPlaced.shape !== "RECT"}
                            onChange={(e) => patchPlaced(selectedPlaced.tableId, { height: clamp(Number(e.target.value) || 40, 40, 400) })} />
                        </div>
                      </div>
                      <div>
                        <div style={label}>Rotation · {selectedPlaced.rotation}°</div>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button type="button" style={{ ...btn, flex: 1, justifyContent: "center" }} onClick={() => patchPlaced(selectedPlaced.tableId, { rotation: (selectedPlaced.rotation + 345) % 360 })}>↺ 15°</button>
                          <button type="button" style={{ ...btn, flex: 1, justifyContent: "center" }} onClick={() => patchPlaced(selectedPlaced.tableId, { rotation: (selectedPlaced.rotation + 90) % 360 })}>90°</button>
                          <button type="button" style={{ ...btn, flex: 1, justifyContent: "center" }} onClick={() => patchPlaced(selectedPlaced.tableId, { rotation: (selectedPlaced.rotation + 15) % 360 })}>↻ 15°</button>
                        </div>
                      </div>
                      <button type="button" style={{ ...btn, justifyContent: "center", color: "var(--danger)" }} onClick={unplaceSelected}>Remove from floor</button>
                      <div style={{ fontSize: 11, color: "var(--text-tertiary)", lineHeight: 1.4 }}>Arrow keys nudge (Shift = bigger steps). The table is kept; it just becomes unplaced.</div>
                    </div>
                  );
                })() : selectedWall ? (
                  <div style={{ display: "grid", gap: 12 }}>
                    <div style={label}>Wall</div>
                    <div style={{ fontSize: 13 }}>Length: <strong>{Math.round(Math.hypot(selectedWall.x2 - selectedWall.x1, selectedWall.y2 - selectedWall.y1))}</strong></div>
                    <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>Drag the round handles to adjust its ends.</div>
                    <button type="button" style={{ ...btn, justifyContent: "center", color: "var(--danger)" }} onClick={unplaceSelected}>Delete wall</button>
                  </div>
                ) : (
                  <div style={{ display: "grid", gap: 10 }}>
                    <div style={label}>This floor</div>
                    <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                      Tables: <strong>{draft.placed.length}</strong><br />
                      Seats: <strong>{totalSeats}</strong><br />
                      Walls: <strong>{draft.walls.length}</strong>
                    </div>
                    {draft.walls.length > 0 ? (
                      <button type="button" style={{ ...btn, justifyContent: "center" }} onClick={async () => { if (await dialog.confirm("Remove every wall on this floor? Tables stay where they are.", { title: "Clear walls", confirmText: "Clear walls", destructive: true })) commit({ ...draft, walls: [] }); }}>Clear walls</button>
                    ) : null}
                    <div style={{ fontSize: 11, color: "var(--text-tertiary)", lineHeight: 1.5 }}>Select a table or wall to edit it. Changes are only stored when you press Save.</div>
                  </div>
                )}
              </aside>
            </div>
          )}
        </>
      )}
    </div>
  );
}
