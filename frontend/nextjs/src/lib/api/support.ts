import { handleUnauthorized } from "./common";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8080";

export type TicketCategory = "BUG" | "BILLING" | "HOW_TO" | "FEATURE_REQUEST" | "PRINTER_HARDWARE" | "ACCOUNT" | "OTHER";
export type TicketPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING_ON_CUSTOMER" | "RESOLVED" | "CLOSED";

export type SupportMessage = {
  id: string;
  authorType: "CUSTOMER" | "SUPPORT" | "SYSTEM";
  authorName: string;
  body: string;
  internal: boolean;
  createdAt: string;
};

export type SupportTicket = {
  id: string;
  ticketNo: number;
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  requesterName: string;
  requesterEmail: string | null;
  requesterRole: string | null;
  tenantId: string;
  tenantName: string | null;
  outletId: string | null;
  outletName: string | null;
  assignedToId: string | null;
  assignedToName: string | null;
  pageUrl: string | null;
  context: string | null;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  unread: boolean;
  messages: SupportMessage[] | null;
};

export type SupportSummary = {
  byStatus: Record<TicketStatus, number>;
  active: number;
  unassigned: number;
  urgent: number;
  awaitingSupport: number;
};

/** Which portal the call comes from decides which login token is used. */
function token(): string | null {
  if (typeof window === "undefined") return null;
  const p = window.location.pathname;
  if (p.startsWith("/tenant-admin")) return sessionStorage.getItem("fg_tenant_admin_access_token");
  if (p.startsWith("/client-admin")) return sessionStorage.getItem("fg_client_admin_access_token");
  return sessionStorage.getItem("fg_staff_access_token");
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const t = token();
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.message) msg = body.message;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

const qs = (o: Record<string, string | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "" && v !== false) p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : "";
};

// ---- customers (restaurant owners and POS staff) ----
export const supportApi = {
  create: (input: { subject: string; description: string; category: TicketCategory; priority: TicketPriority; outletId?: string | null; pageUrl?: string; context?: string }) =>
    http<SupportTicket>(`/api/v1/support/tickets`, { method: "POST", body: JSON.stringify(input) }),
  list: (status?: string) => http<SupportTicket[]>(`/api/v1/support/tickets${qs({ status })}`),
  get: (id: string) => http<SupportTicket>(`/api/v1/support/tickets/${id}`),
  reply: (id: string, body: string) => http<SupportTicket>(`/api/v1/support/tickets/${id}/reply`, { method: "POST", body: JSON.stringify({ body }) }),
  close: (id: string) => http<SupportTicket>(`/api/v1/support/tickets/${id}/close`, { method: "POST" }),
  unread: () => http<{ unread: number }>(`/api/v1/support/tickets/unread-count`),
};

// ---- platform team (super admin) ----
export const supportAdminApi = {
  list: (f: { status?: string; priority?: string; category?: string; assignee?: string; unread?: boolean; q?: string }) =>
    http<SupportTicket[]>(`/api/v1/internal/support/tickets${qs(f)}`),
  summary: () => http<SupportSummary>(`/api/v1/internal/support/summary`),
  get: (id: string) => http<SupportTicket>(`/api/v1/internal/support/tickets/${id}`),
  reply: (id: string, input: { body: string; internal?: boolean; setStatus?: TicketStatus }) =>
    http<SupportTicket>(`/api/v1/internal/support/tickets/${id}/reply`, { method: "POST", body: JSON.stringify(input) }),
  update: (id: string, input: { status?: TicketStatus; priority?: TicketPriority; assignToMe?: boolean; unassign?: boolean }) =>
    http<SupportTicket>(`/api/v1/internal/support/tickets/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  unread: () => http<{ unread: number }>(`/api/v1/internal/support/unread-count`),
};

export const CATEGORY_LABEL: Record<TicketCategory, string> = {
  BUG: "Something is broken",
  BILLING: "Billing & payments",
  HOW_TO: "How do I…?",
  FEATURE_REQUEST: "Feature request",
  PRINTER_HARDWARE: "Printer / hardware",
  ACCOUNT: "Account & access",
  OTHER: "Something else",
};

export const STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  WAITING_ON_CUSTOMER: "Waiting on you",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

export const PRIORITY_LABEL: Record<TicketPriority, string> = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" };
