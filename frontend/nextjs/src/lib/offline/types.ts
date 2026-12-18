export type OrderItemLocal = {
  id: string;
  itemId: string;
  itemName: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  status: string;
};

export type OrderLocal = {
  id: string;
  outletId: string;
  deviceId: string;
  shiftId: string;
  employeeId: string;
  tableId: string | null;
  tableName: string | null;
  orderType: string;
  status: string;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  grandTotal: number;
  notes: string | null;
  createdAt: string;
  outletName?: string;
  sourceChannel?: string;
  externalOrderId?: string;
  items: OrderItemLocal[];
  /** Local bookkeeping, never sent to the server. */
  _pending?: boolean;
  _paid?: number;
};

export type OutboxOp = {
  seq?: number;
  /** Order this op belongs to; later ops for a failed order are held back. */
  orderId: string;
  kind: "create" | "addItem" | "cancelItem" | "serve" | "bill" | "pay" | "status" | "itemStatus";
  method: string;
  /** Path + query, e.g. /api/v1/pos/orders/abc/bill */
  path: string;
  body: string | null;
  idempotencyKey?: string;
  createdAt: number;
  attempts: number;
  state: "pending" | "failed";
  error?: string;
  /** Order statuses that mean a replayed transition was in fact already applied on the server. */
  expectStatuses?: string[];
  /** For item-level ops: the item and the status it must already have on the server. */
  expectItem?: { id: string; status: string };
};

export type OfflineState = {
  online: boolean;
  pending: number;
  failed: number;
  syncing: boolean;
  authBlocked: boolean;
  lastSyncedAt: number | null;
};
