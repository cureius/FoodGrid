import { useCallback, useEffect, useRef, useState } from "react";

export type View = { zoom: number; x: number; y: number };

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;
/** Always keep at least this many px of the content visible so it can never be lost off-screen. */
const KEEP_VISIBLE = 120;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Figma / Canva style navigation for a fixed-size piece of content inside a viewport element:
 *  - wheel / two-finger scroll pans, Ctrl/⌘ + wheel (and trackpad pinch) zooms towards the cursor
 *  - startPan() lets the caller begin a drag-pan (empty-space drag, Space+drag, middle mouse, hand tool)
 *  - fit() centres the content and scales it to the viewport
 * The caller renders the content inside the viewport, translated by view.x/view.y and sized by view.zoom.
 */
export function usePanZoom(content: { w: number; h: number } | null, fitKey?: string | null) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const cw = content?.w ?? 0;
  const ch = content?.h ?? 0;

  const clampView = useCallback((v: View): View => {
    if (!el || !cw) return v;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    return {
      zoom: v.zoom,
      x: clamp(v.x, KEEP_VISIBLE - cw * v.zoom, vw - KEEP_VISIBLE),
      y: clamp(v.y, KEEP_VISIBLE - ch * v.zoom, vh - KEEP_VISIBLE),
    };
  }, [el, cw, ch]);

  const fit = useCallback(() => {
    if (!el || !cw) return;
    const pad = 48;
    const zoom = clamp(Math.min((el.clientWidth - pad) / cw, (el.clientHeight - pad) / ch), MIN_ZOOM, 1.5);
    setView({ zoom, x: (el.clientWidth - cw * zoom) / 2, y: (el.clientHeight - ch * zoom) / 2 });
  }, [el, cw, ch]);

  // Fit when the viewport appears, the floor changes or its size changes.
  useEffect(() => { fit(); }, [fit, fitKey]);

  /** Zoom to an absolute level, keeping the point (cx, cy) (viewport px) fixed; defaults to the viewport centre. */
  const zoomTo = useCallback((next: number, cx?: number, cy?: number) => {
    if (!el) return;
    const z = clamp(next, MIN_ZOOM, MAX_ZOOM);
    const px = cx ?? el.clientWidth / 2;
    const py = cy ?? el.clientHeight / 2;
    const v = viewRef.current;
    const k = z / v.zoom;
    setView(clampView({ zoom: z, x: px - (px - v.x) * k, y: py - (py - v.y) * k }));
  }, [el, clampView]);

  // Wheel: needs a non-passive listener so the page itself does not scroll or zoom.
  useEffect(() => {
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const factor = Math.exp(-clamp(dy, -25, 25) * 0.008);
        zoomTo(viewRef.current.zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
      } else {
        const v = viewRef.current;
        // Shift + wheel pans sideways, like most design tools.
        const mx = e.shiftKey && dx === 0 ? dy : dx;
        const my = e.shiftKey && dx === 0 ? 0 : dy;
        setView(clampView({ ...v, x: v.x - mx, y: v.y - my }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [el, zoomTo, clampView]);

  /** Begin a drag-pan. A press that never moves calls onClick instead (e.g. to clear the selection). */
  const startPan = useCallback((e: { button: number; clientX: number; clientY: number }, onClick?: () => void) => {
    if (e.button !== 0 && e.button !== 1) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const v0 = viewRef.current;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moved) {
        if (Math.hypot(dx, dy) < 4) return;
        moved = true;
        setPanning(true);
      }
      setView(clampView({ ...v0, x: v0.x + dx, y: v0.y + dy }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (moved) setPanning(false);
      else onClick?.();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }, [clampView]);

  /** Logical (content) coordinates at the centre of what is currently visible. */
  const visibleCentre = useCallback(() => {
    const v = viewRef.current;
    if (!el) return { x: cw / 2, y: ch / 2 };
    return { x: (el.clientWidth / 2 - v.x) / v.zoom, y: (el.clientHeight / 2 - v.y) / v.zoom };
  }, [el, cw, ch]);

  return { ref: setEl, view, panning, fit, zoomTo, startPan, visibleCentre };
}
