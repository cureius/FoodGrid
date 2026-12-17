"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { dialog, subscribeDialog, type DialogRequest } from "@/lib/dialog";

const VARIANT = {
  success: { icon: CheckCircle2, color: "var(--success)", bg: "var(--success-light)" },
  error: { icon: XCircle, color: "var(--danger)", bg: "var(--danger-light)" },
  warning: { icon: AlertTriangle, color: "var(--warning)", bg: "var(--warning-light)" },
  info: { icon: Info, color: "var(--primary)", bg: "var(--bg-tertiary)" },
} as const;

/** Renders alert/confirm requests from `dialog.alert()` / `dialog.confirm()` as an in-app modal. */
export default function DialogHost() {
  const [queue, setQueue] = useState<DialogRequest[]>([]);
  const okRef = useRef<HTMLButtonElement>(null);
  const current = queue[0];

  useEffect(() => subscribeDialog((req) => setQueue((q) => [...q, req])), []);

  const close = (result: boolean) => {
    if (!current) return;
    current.resolve(result);
    setQueue((q) => q.slice(1));
  };

  useEffect(() => {
    if (!current) return;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  if (!current) return null;
  const v = VARIANT[current.variant];
  const Icon = v.icon;
  const isConfirm = current.kind === "confirm";

  return (
    <div
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(false); }}
      style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(8, 12, 24, 0.6)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div
        role={isConfirm ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby="fg-dialog-title"
        aria-describedby="fg-dialog-msg"
        style={{ width: "100%", maxWidth: 420, background: "var(--bg-surface)", color: "var(--text-primary)", border: "1px solid var(--component-border)", borderRadius: 18, boxShadow: "0 24px 60px rgba(0,0,0,0.35)", padding: 24 }}
      >
        <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
          <div style={{ flexShrink: 0, width: 40, height: 40, borderRadius: 12, background: v.bg, color: v.color, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Icon size={22} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div id="fg-dialog-title" style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>{current.title}</div>
            <div id="fg-dialog-msg" style={{ fontSize: 14, lineHeight: 1.5, color: "var(--text-secondary)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{current.message}</div>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 }}>
          {isConfirm && (
            <button type="button" onClick={() => close(false)} style={{ padding: "9px 16px", borderRadius: 10, border: "1px solid var(--component-border)", background: "transparent", color: "var(--text-primary)", fontWeight: 700, cursor: "pointer" }}>
              {current.cancelText}
            </button>
          )}
          <button
            ref={okRef}
            type="button"
            onClick={() => close(true)}
            style={{ padding: "9px 18px", borderRadius: 10, border: "none", background: current.destructive ? "var(--danger)" : "var(--primary)", color: "#fff", fontWeight: 700, cursor: "pointer" }}
          >
            {current.confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

export { dialog };
