"use client";

import React from "react";
import { PRIORITY_LABEL, STATUS_LABEL, type SupportMessage, type TicketPriority, type TicketStatus } from "@/lib/api/support";

export const STATUS_COLOR: Record<TicketStatus, { bg: string; fg: string }> = {
  OPEN: { bg: "var(--info-light, #e0edff)", fg: "var(--info, #2563eb)" },
  IN_PROGRESS: { bg: "var(--warning-light, #fff4d6)", fg: "var(--warning, #b7791f)" },
  WAITING_ON_CUSTOMER: { bg: "#f3e8ff", fg: "#7e22ce" },
  RESOLVED: { bg: "var(--success-light, #dcfce7)", fg: "var(--success, #15803d)" },
  CLOSED: { bg: "var(--bg-muted, #eee)", fg: "var(--text-muted, #666)" },
};

export const PRIORITY_COLOR: Record<TicketPriority, string> = {
  LOW: "var(--text-muted, #888)",
  NORMAL: "var(--info, #2563eb)",
  HIGH: "var(--warning, #d97706)",
  URGENT: "var(--danger, #dc2626)",
};

export function StatusBadge({ status, customerView }: { status: TicketStatus; customerView?: boolean }) {
  const c = STATUS_COLOR[status];
  const label = customerView || status !== "WAITING_ON_CUSTOMER" ? STATUS_LABEL[status] : "Waiting on customer";
  return (
    <span style={{ background: c.bg, color: c.fg, padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>
      {label}
    </span>
  );
}

export function PriorityDot({ priority }: { priority: TicketPriority }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 600, color: PRIORITY_COLOR[priority] }}>
      <span style={{ width: 8, height: 8, borderRadius: 99, background: PRIORITY_COLOR[priority] }} />
      {PRIORITY_LABEL[priority]}
    </span>
  );
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export const fullDate = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const card: React.CSSProperties = {
  background: "var(--bg-card)",
  border: "1px solid var(--border-light)",
  borderRadius: 14,
};

export const input: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 10,
  border: "1px solid var(--border-medium, var(--border-light))",
  background: "var(--bg-card)",
  color: "var(--text-primary)",
  fontSize: 14,
  fontFamily: "inherit",
  boxSizing: "border-box",
};

export const primaryBtn: React.CSSProperties = {
  padding: "10px 18px",
  borderRadius: 10,
  border: "none",
  background: "var(--primary, #6d4aff)",
  color: "#fff",
  fontWeight: 700,
  fontSize: 14,
  cursor: "pointer",
};

export const ghostBtn: React.CSSProperties = {
  padding: "9px 14px",
  borderRadius: 10,
  border: "1px solid var(--border-medium, var(--border-light))",
  background: "var(--bg-card)",
  color: "var(--text-primary)",
  fontWeight: 600,
  fontSize: 13,
  cursor: "pointer",
};

/** The conversation. System events are shown as slim centred lines, internal notes in a yellow box. */
export function Thread({ messages, viewer }: { messages: SupportMessage[]; viewer: "customer" | "support" }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {messages.map((m) => {
        if (m.authorType === "SYSTEM") {
          return (
            <div key={m.id} style={{ textAlign: "center", fontSize: 12, color: "var(--text-muted)" }}>
              {m.body} · {timeAgo(m.createdAt)}
            </div>
          );
        }
        const mine = (viewer === "customer") === (m.authorType === "CUSTOMER");
        return (
          <div key={m.id} style={{ display: "flex", justifyContent: mine ? "flex-end" : "flex-start" }}>
            <div
              style={{
                maxWidth: "82%",
                padding: "10px 14px",
                borderRadius: 14,
                background: m.internal ? "#fff8d6" : mine ? "var(--primary, #6d4aff)" : "var(--bg-muted, #f2f2f5)",
                color: m.internal ? "#5c4a00" : mine ? "#fff" : "var(--text-primary)",
                border: m.internal ? "1px dashed #d8b800" : "none",
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, opacity: 0.85, marginBottom: 3 }}>
                {m.internal ? "Internal note · " : ""}
                {m.authorName} · {fullDate(m.createdAt)}
              </div>
              <div style={{ fontSize: 14, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{m.body}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
