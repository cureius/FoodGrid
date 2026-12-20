"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { LifeBuoy, Plus, ArrowLeft, Send, CheckCircle2 } from "lucide-react";
import { CATEGORY_LABEL, supportApi, type SupportTicket, type TicketCategory, type TicketPriority } from "@/lib/api/support";
import { dialog } from "@/lib/dialog";
import { notifySupportChanged } from "@/hooks/useSupportUnread";
import { PriorityDot, StatusBadge, Thread, card, ghostBtn, input, primaryBtn, timeAgo } from "./shared";

/**
 * Customer-side support: raise a ticket, follow it, reply, and close it once sorted.
 * Used by restaurant owners (client admin) and POS staff; the API scopes what each can see.
 */
export default function SupportDesk() {
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [filter, setFilter] = useState<"active" | "done">("active");

  const load = useCallback(async () => {
    try {
      setTickets(await supportApi.list());
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Could not load your tickets");
    }
  }, []);

  useEffect(() => {
    load();
    const id = new URLSearchParams(window.location.search).get("ticket");
    if (id) setOpenId(id);
    const t = setInterval(load, 45_000);
    return () => clearInterval(t);
  }, [load]);

  const shown = useMemo(
    () => (tickets ?? []).filter((t) => (filter === "active" ? t.status !== "RESOLVED" && t.status !== "CLOSED" : t.status === "RESOLVED" || t.status === "CLOSED")),
    [tickets, filter]
  );

  if (openId) {
    return (
      <Shell>
        <TicketView
          id={openId}
          onBack={() => {
            setOpenId(null);
            load();
            notifySupportChanged();
          }}
        />
      </Shell>
    );
  }

  return (
    <Shell>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: "var(--text-primary)", margin: 0 }}>Help & support</h1>
          <p style={{ color: "var(--text-muted)", margin: "4px 0 0" }}>Stuck on something? Tell us and we'll get back to you here and by email.</p>
        </div>
        <button style={{ ...primaryBtn, display: "inline-flex", alignItems: "center", gap: 8 }} onClick={() => setComposing(true)}>
          <Plus size={18} /> New ticket
        </button>
      </div>

      {composing && (
        <NewTicketForm
          onCancel={() => setComposing(false)}
          onCreated={(t) => {
            setComposing(false);
            setOpenId(t.id);
            load();
          }}
        />
      )}

      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        {(["active", "done"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            style={{ ...ghostBtn, ...(filter === f ? { background: "var(--primary-light, #eee9ff)", borderColor: "var(--primary, #6d4aff)", color: "var(--primary, #6d4aff)" } : {}) }}
          >
            {f === "active" ? "Open tickets" : "Resolved"}
          </button>
        ))}
      </div>

      {error && <div style={{ ...card, padding: 16, color: "var(--danger)", marginBottom: 12 }}>{error}</div>}

      {tickets === null && !error ? (
        <div style={{ color: "var(--text-muted)", padding: 24 }}>Loading…</div>
      ) : shown.length === 0 ? (
        <div style={{ ...card, padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
          <LifeBuoy size={36} style={{ opacity: 0.5, marginBottom: 8 }} />
          <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>{filter === "active" ? "No open tickets" : "Nothing resolved yet"}</div>
          <div style={{ fontSize: 14, marginTop: 4 }}>{filter === "active" ? "If something isn't working, raise a ticket and we'll look into it." : "Resolved tickets show up here."}</div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {shown.map((t) => (
            <button
              key={t.id}
              onClick={() => setOpenId(t.id)}
              style={{ ...card, padding: "14px 16px", textAlign: "left", cursor: "pointer", display: "flex", gap: 12, alignItems: "center", borderColor: t.unread ? "var(--primary, #6d4aff)" : undefined }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ color: "var(--text-muted)", fontSize: 13, fontWeight: 600 }}>#{t.ticketNo}</span>
                  <span style={{ fontWeight: t.unread ? 800 : 700, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.subject}</span>
                  {t.unread && <span style={{ background: "var(--primary, #6d4aff)", color: "#fff", fontSize: 11, fontWeight: 800, padding: "2px 8px", borderRadius: 99 }}>New reply</span>}
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4, display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <span>{CATEGORY_LABEL[t.category]}</span>
                  <span>·</span>
                  <span>Updated {timeAgo(t.lastActivityAt)}</span>
                  {t.outletName && (
                    <>
                      <span>·</span>
                      <span>{t.outletName}</span>
                    </>
                  )}
                </div>
              </div>
              <StatusBadge status={t.status} customerView />
            </button>
          ))}
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: "24px clamp(16px, 3vw, 32px)", maxWidth: 900, margin: "0 auto", width: "100%", boxSizing: "border-box" }}>{children}</div>;
}

function NewTicketForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (t: SupportTicket) => void }) {
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<TicketCategory>("BUG");
  const [priority, setPriority] = useState<TicketPriority>("NORMAL");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!subject.trim() || !description.trim()) {
      dialog.alert("Please add a short title and describe what happened.", { variant: "warning" });
      return;
    }
    setBusy(true);
    try {
      // Where the user was and on what device helps us reproduce the problem.
      const context = JSON.stringify({ screen: `${window.innerWidth}x${window.innerHeight}`, browser: navigator.userAgent.slice(0, 160) });
      const created = await supportApi.create({ subject: subject.trim(), description: description.trim(), category, priority, pageUrl: document.referrer || window.location.href, context });
      notifySupportChanged();
      onCreated(created);
    } catch (e: any) {
      dialog.alert(e?.message ?? "Could not send your ticket", { variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const label: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: "var(--text-secondary, var(--text-primary))", marginBottom: 6, display: "block" };
  return (
    <div style={{ ...card, padding: 20, marginBottom: 20 }}>
      <div style={{ fontWeight: 800, fontSize: 17, color: "var(--text-primary)", marginBottom: 14 }}>What do you need help with?</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginBottom: 14 }}>
        <div>
          <label style={label}>Topic</label>
          <select style={input} value={category} onChange={(e) => setCategory(e.target.value as TicketCategory)}>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label style={label}>How urgent is it?</label>
          <select style={input} value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
            <option value="LOW">Low — a question, no rush</option>
            <option value="NORMAL">Normal — it's annoying</option>
            <option value="HIGH">High — it slows service</option>
            <option value="URGENT">Urgent — we can't take orders</option>
          </select>
        </div>
      </div>
      <label style={label}>Title</label>
      <input style={{ ...input, marginBottom: 14 }} placeholder="e.g. Bill won't print on the counter printer" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} />
      <label style={label}>What happened?</label>
      <textarea style={{ ...input, minHeight: 130, resize: "vertical", marginBottom: 14 }} placeholder="What were you doing, what did you expect, and what happened instead?" value={description} onChange={(e) => setDescription(e.target.value)} />
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <button style={ghostBtn} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button style={{ ...primaryBtn, opacity: busy ? 0.7 : 1 }} onClick={submit} disabled={busy}>
          {busy ? "Sending…" : "Send ticket"}
        </button>
      </div>
    </div>
  );
}

function TicketView({ id, onBack }: { id: string; onBack: () => void }) {
  const [t, setT] = useState<SupportTicket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setT(await supportApi.get(id));
      notifySupportChanged();
    } catch (e: any) {
      setError(e?.message ?? "Could not open this ticket");
    }
  }, [id]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  async function send() {
    if (!reply.trim()) return;
    setBusy(true);
    try {
      setT(await supportApi.reply(id, reply.trim()));
      setReply("");
    } catch (e: any) {
      dialog.alert(e?.message ?? "Could not send your reply", { variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    if (!(await dialog.confirm("Close this ticket? You can still open a new one later.", { confirmText: "Close ticket" }))) return;
    try {
      setT(await supportApi.close(id));
    } catch (e: any) {
      dialog.alert(e?.message ?? "Could not close the ticket", { variant: "error" });
    }
  }

  const back = (
    <button onClick={onBack} style={{ ...ghostBtn, display: "inline-flex", alignItems: "center", gap: 6, marginBottom: 16 }}>
      <ArrowLeft size={16} /> All tickets
    </button>
  );
  if (error) return <div>{back}<div style={{ ...card, padding: 20, color: "var(--danger)" }}>{error}</div></div>;
  if (!t) return <div>{back}<div style={{ color: "var(--text-muted)" }}>Loading…</div></div>;

  const finished = t.status === "CLOSED";
  return (
    <div>
      {back}
      <div style={{ ...card, padding: 20, marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ color: "var(--text-muted)", fontSize: 13, fontWeight: 700 }}>Ticket #{t.ticketNo}</div>
            <h2 style={{ fontSize: 21, margin: "2px 0 6px", color: "var(--text-primary)", wordBreak: "break-word" }}>{t.subject}</h2>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 13, color: "var(--text-muted)" }}>
              <span>{CATEGORY_LABEL[t.category]}</span>
              <PriorityDot priority={t.priority} />
              <span>Opened {timeAgo(t.createdAt)}</span>
            </div>
          </div>
          <StatusBadge status={t.status} customerView />
        </div>
        {t.status === "WAITING_ON_CUSTOMER" && (
          <div style={{ marginTop: 14, padding: "10px 14px", borderRadius: 10, background: "#f3e8ff", color: "#6b21a8", fontSize: 14, fontWeight: 600 }}>
            We need a bit more information from you — please reply below.
          </div>
        )}
        {t.status === "RESOLVED" && (
          <div style={{ marginTop: 14, padding: "10px 14px", borderRadius: 10, background: "var(--success-light, #dcfce7)", color: "var(--success, #15803d)", fontSize: 14, fontWeight: 600, display: "flex", gap: 8, alignItems: "center" }}>
            <CheckCircle2 size={18} /> Marked as resolved. Still broken? Reply below and we'll reopen it.
          </div>
        )}
      </div>

      <div style={{ ...card, padding: 20, marginBottom: 14 }}>
        <Thread messages={t.messages ?? []} viewer="customer" />
      </div>

      {finished ? (
        <div style={{ ...card, padding: 16, color: "var(--text-muted)", textAlign: "center" }}>This ticket is closed. If you still need help, please open a new one.</div>
      ) : (
        <div style={{ ...card, padding: 16 }}>
          <textarea
            style={{ ...input, minHeight: 90, resize: "vertical", marginBottom: 10 }}
            placeholder="Write a reply…"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") send();
            }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <button style={ghostBtn} onClick={close}>
              This is sorted — close ticket
            </button>
            <button style={{ ...primaryBtn, display: "inline-flex", alignItems: "center", gap: 8, opacity: busy || !reply.trim() ? 0.6 : 1 }} onClick={send} disabled={busy || !reply.trim()}>
              <Send size={16} /> Send reply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
