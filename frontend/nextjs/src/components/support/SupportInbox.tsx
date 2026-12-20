"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Search, Send, UserCheck, ExternalLink, Inbox, Clock, Flame, UserX } from "lucide-react";
import {
  CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL, supportAdminApi,
  type SupportSummary, type SupportTicket, type TicketPriority, type TicketStatus,
} from "@/lib/api/support";
import { dialog } from "@/lib/dialog";
import { notifySupportChanged } from "@/hooks/useSupportUnread";
import { PriorityDot, StatusBadge, Thread, card, ghostBtn, input, primaryBtn, timeAgo } from "./shared";

type View = "ACTIVE" | "UNASSIGNED" | "ME" | "RESOLVED" | "CLOSED" | "ALL";

const VIEWS: { key: View; label: string }[] = [
  { key: "ACTIVE", label: "Active" },
  { key: "UNASSIGNED", label: "Unassigned" },
  { key: "ME", label: "Mine" },
  { key: "RESOLVED", label: "Resolved" },
  { key: "CLOSED", label: "Closed" },
  { key: "ALL", label: "All" },
];

/** The platform owner's support inbox: triage, assign, reply, leave internal notes, change status. */
export default function SupportInbox() {
  const [view, setView] = useState<View>("ACTIVE");
  const [priority, setPriority] = useState("");
  const [q, setQ] = useState("");
  const [list, setList] = useState<SupportTicket[] | null>(null);
  const [summary, setSummary] = useState<SupportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const f: Parameters<typeof supportAdminApi.list>[0] = { priority: priority || undefined, q: q.trim() || undefined };
      if (view === "ACTIVE") f.status = "ACTIVE";
      if (view === "UNASSIGNED") { f.status = "ACTIVE"; f.assignee = "UNASSIGNED"; }
      if (view === "ME") { f.status = "ACTIVE"; f.assignee = "ME"; }
      if (view === "RESOLVED") f.status = "RESOLVED";
      if (view === "CLOSED") f.status = "CLOSED";
      const [l, s] = await Promise.all([supportAdminApi.list(f), supportAdminApi.summary()]);
      setList(l);
      setSummary(s);
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Could not load the inbox");
    }
  }, [view, priority, q]);

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("ticket");
    if (id) setOpenId(id);
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const stat = (icon: React.ReactNode, label: string, value: number | undefined, tone?: string) => (
    <div style={{ ...card, padding: "14px 16px", display: "flex", gap: 12, alignItems: "center", flex: "1 1 160px" }}>
      <div style={{ width: 38, height: 38, borderRadius: 10, display: "grid", placeItems: "center", background: "var(--bg-muted)", color: tone ?? "var(--text-primary)" }}>{icon}</div>
      <div>
        <div style={{ fontSize: 22, fontWeight: 800, color: "var(--text-primary)", lineHeight: 1 }}>{value ?? "–"}</div>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 3 }}>{label}</div>
      </div>
    </div>
  );

  return (
    <div style={{ padding: "28px clamp(16px, 3vw, 32px)", background: "var(--bg-app)", minHeight: "100vh", boxSizing: "border-box" }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 30, fontWeight: 800, color: "var(--text-primary)", margin: 0 }}>Support inbox</h1>
        <p style={{ color: "var(--text-muted)", margin: "4px 0 0" }}>Tickets raised by restaurant owners and their staff.</p>
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
        {stat(<Inbox size={20} />, "Active tickets", summary?.active)}
        {stat(<Clock size={20} />, "Awaiting your reply", summary?.awaitingSupport, "var(--warning, #d97706)")}
        {stat(<UserX size={20} />, "Unassigned", summary?.unassigned)}
        {stat(<Flame size={20} />, "Urgent", summary?.urgent, "var(--danger, #dc2626)")}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: openId ? "minmax(300px, 400px) 1fr" : "1fr", gap: 16, alignItems: "start" }} className="support-grid">
        <div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            {VIEWS.map((v) => (
              <button
                key={v.key}
                onClick={() => setView(v.key)}
                style={{ ...ghostBtn, padding: "7px 12px", ...(view === v.key ? { background: "var(--primary-light, #eee9ff)", borderColor: "var(--primary, #6d4aff)", color: "var(--primary, #6d4aff)" } : {}) }}
              >
                {v.label}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <div style={{ position: "relative", flex: 1 }}>
              <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
              <input style={{ ...input, paddingLeft: 36 }} placeholder="Search ticket #, title, person…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select style={{ ...input, width: 130 }} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="">Any priority</option>
              {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>

          {error && <div style={{ ...card, padding: 14, color: "var(--danger)", marginBottom: 10 }}>{error}</div>}
          {list === null && !error ? (
            <div style={{ color: "var(--text-muted)", padding: 20 }}>Loading…</div>
          ) : list && list.length === 0 ? (
            <div style={{ ...card, padding: 36, textAlign: "center", color: "var(--text-muted)" }}>Nothing here. 🎉</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {list?.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setOpenId(t.id)}
                  style={{ ...card, padding: "12px 14px", textAlign: "left", cursor: "pointer", borderColor: openId === t.id ? "var(--primary, #6d4aff)" : t.unread ? "var(--primary-border, var(--border-medium))" : undefined, boxShadow: openId === t.id ? "0 0 0 2px var(--primary-light, #eee9ff)" : undefined }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", minWidth: 0 }}>
                      {t.unread && <span style={{ width: 9, height: 9, borderRadius: 99, background: "var(--primary, #6d4aff)", flexShrink: 0 }} />}
                      <span style={{ color: "var(--text-muted)", fontSize: 12, fontWeight: 700 }}>#{t.ticketNo}</span>
                      <span style={{ fontWeight: t.unread ? 800 : 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.subject}</span>
                    </div>
                    <StatusBadge status={t.status} />
                  </div>
                  <div style={{ display: "flex", gap: 10, marginTop: 6, fontSize: 12, color: "var(--text-muted)", flexWrap: "wrap", alignItems: "center" }}>
                    <b style={{ color: "var(--text-secondary, var(--text-primary))" }}>{t.tenantName ?? "Unknown client"}</b>
                    <span>{t.requesterName}</span>
                    <PriorityDot priority={t.priority} />
                    <span>{timeAgo(t.lastActivityAt)}</span>
                    {t.assignedToName ? <span>→ {t.assignedToName}</span> : <span style={{ color: "var(--warning, #d97706)", fontWeight: 600 }}>Unassigned</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {openId && (
          <TicketPanel
            key={openId}
            id={openId}
            onClose={() => setOpenId(null)}
            onChanged={() => {
              load();
              notifySupportChanged();
            }}
          />
        )}
      </div>
      <style>{`@media (max-width: 900px) { .support-grid { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}

function TicketPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const [t, setT] = useState<SupportTicket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const [setStatus, setSetStatus] = useState<"" | TicketStatus>("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setT(await supportAdminApi.get(id));
      onChanged();
    } catch (e: any) {
      setError(e?.message ?? "Could not open the ticket");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function patch(input: Parameters<typeof supportAdminApi.update>[1]) {
    try {
      setT(await supportAdminApi.update(id, input));
      onChanged();
    } catch (e: any) {
      dialog.alert(e?.message ?? "Update failed", { variant: "error" });
    }
  }

  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    try {
      setT(await supportAdminApi.reply(id, { body: text.trim(), internal, setStatus: setStatus || undefined }));
      setText("");
      setSetStatus("");
      setInternal(false);
      onChanged();
    } catch (e: any) {
      dialog.alert(e?.message ?? "Could not send", { variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  if (error) return <div style={{ ...card, padding: 20, color: "var(--danger)" }}>{error}</div>;
  if (!t) return <div style={{ ...card, padding: 20, color: "var(--text-muted)" }}>Loading…</div>;

  const meta = (k: string, v: React.ReactNode) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, color: "var(--text-muted)", fontWeight: 700 }}>{k}</div>
      <div style={{ fontSize: 14, color: "var(--text-primary)", wordBreak: "break-word" }}>{v || "—"}</div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      <div style={{ ...card, padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ color: "var(--text-muted)", fontSize: 13, fontWeight: 700 }}>Ticket #{t.ticketNo} · {CATEGORY_LABEL[t.category]}</div>
            <h2 style={{ fontSize: 20, margin: "2px 0 0", color: "var(--text-primary)", wordBreak: "break-word" }}>{t.subject}</h2>
          </div>
          <button style={ghostBtn} onClick={onClose}>Close</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14, marginTop: 16 }}>
          {meta("Client", t.tenantName)}
          {meta("Outlet", t.outletName)}
          {meta("Raised by", <>{t.requesterName}{t.requesterRole ? ` (${t.requesterRole === "POS_USER" ? "POS staff" : "Owner"})` : ""}</>)}
          {meta("Email", t.requesterEmail ? <a href={`mailto:${t.requesterEmail}`} style={{ color: "var(--primary)" }}>{t.requesterEmail}</a> : null)}
          {meta("Opened", timeAgo(t.createdAt))}
          {meta("First response", t.firstResponseAt ? timeAgo(t.firstResponseAt) : "Not yet")}
        </div>
        {t.pageUrl && (
          <div style={{ marginTop: 12, fontSize: 12, color: "var(--text-muted)", display: "flex", gap: 6, alignItems: "center", wordBreak: "break-all" }}>
            <ExternalLink size={13} /> Raised from {t.pageUrl}
          </div>
        )}

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16, alignItems: "center" }}>
          <select style={{ ...input, width: "auto" }} value={t.status} onChange={(e) => patch({ status: e.target.value as TicketStatus })}>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{k === "WAITING_ON_CUSTOMER" ? "Waiting on customer" : v}</option>)}
          </select>
          <select style={{ ...input, width: "auto" }} value={t.priority} onChange={(e) => patch({ priority: e.target.value as TicketPriority })}>
            {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v} priority</option>)}
          </select>
          {t.assignedToName ? (
            <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
              Assigned to <b style={{ color: "var(--text-primary)" }}>{t.assignedToName}</b>{" "}
              <button style={{ ...ghostBtn, padding: "4px 8px", fontSize: 12 }} onClick={() => patch({ unassign: true })}>Unassign</button>
            </span>
          ) : (
            <button style={{ ...ghostBtn, display: "inline-flex", gap: 6, alignItems: "center" }} onClick={() => patch({ assignToMe: true })}>
              <UserCheck size={15} /> Take it
            </button>
          )}
          {t.status !== "RESOLVED" && t.status !== "CLOSED" && (
            <button style={{ ...ghostBtn, marginLeft: "auto" }} onClick={() => patch({ status: "RESOLVED" })}>Mark resolved</button>
          )}
        </div>
      </div>

      <div style={{ ...card, padding: 18 }}>
        <Thread messages={t.messages ?? []} viewer="support" />
      </div>

      {t.status === "CLOSED" ? (
        <div style={{ ...card, padding: 14, textAlign: "center", color: "var(--text-muted)" }}>Closed. Change the status above to reopen.</div>
      ) : (
        <div style={{ ...card, padding: 14, borderColor: internal ? "#d8b800" : undefined, background: internal ? "#fffbea" : undefined }}>
          <textarea
            style={{ ...input, minHeight: 100, resize: "vertical", marginBottom: 10, background: internal ? "#fffbea" : undefined, color: internal ? "#5c4a00" : undefined }}
            placeholder={internal ? "Internal note — the customer will NOT see this" : "Reply to the customer (they're emailed and notified in the app)…"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") send(); }}
          />
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center", cursor: "pointer", color: "var(--text-primary)" }}>
                <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note
              </label>
              <select style={{ ...input, width: "auto", padding: "7px 10px" }} value={setStatus} onChange={(e) => setSetStatus(e.target.value as TicketStatus | "")}>
                <option value="">Keep status</option>
                <option value="WAITING_ON_CUSTOMER">…and wait on customer</option>
                <option value="RESOLVED">…and mark resolved</option>
                <option value="IN_PROGRESS">…and set in progress</option>
              </select>
            </div>
            <button style={{ ...primaryBtn, display: "inline-flex", gap: 8, alignItems: "center", opacity: busy || !text.trim() ? 0.6 : 1 }} onClick={send} disabled={busy || !text.trim()}>
              <Send size={16} /> {internal ? "Add note" : "Send reply"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
