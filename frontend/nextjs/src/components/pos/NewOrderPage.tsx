"use client";

import TablePicker from "./TablePicker";
import { orderEntryExitPath } from "@/lib/navOrigin";
import { dialog } from "@/lib/dialog";
import React, { useMemo, useState, useEffect, useRef, useCallback } from "react";
import styles from "./NewOrder.module.css";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  ArrowRight,
  X,
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Check,
  Boxes,
  FileText,
  Loader2,
  CreditCard,
  Wallet,
  Banknote,
  Smartphone,
  Printer,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { usePersistedState } from "@/lib/usePersistedState";
import { ORDER_TYPE_LABEL as TYPE_LABEL, printBillForOrder, printKotForOrder } from "@/lib/printOrder";
import {
  createOrder,
  getOrder,
  addOrderItem,
  billOrder,
  cancelOrderItem,
  updateOrderStatus,
  payOrder,
  createPaymentLink,
  getPaymentStatus,
  listMenuItems,
  getOrderTypePricing,
  applyOrderDiscount,
  type OrderTypePricingEntry,
  listMenuCategories,
  listTables,
  listOutlets,
  type OrderResponse,
  type MenuItemResponse,
  type MenuCategoryResponse,
  type PaymentCreateInput,
  type PaymentLinkResponse,
  type PaymentStatusResponse,
  getImageUrl,
} from "@/lib/api/clientAdmin";
import Image from "next/image";
import { useOutlet } from "@/contexts/OutletContext";
import { printKot } from "@/lib/printKot";
import { choosePrinter, getPrinterPrefs, grantedPorts, serialSupported } from "@/lib/thermalPrinter";
import KotPrinterSettings from "./KotPrinterSettings";

type OrderType = "DINE_IN" | "TAKEAWAY" | "DELIVERY";

type CartLine = {
  menuItem: MenuItemResponse;
  qty: number;
  note?: string;
};

type PaymentMethod = "CASH" | "CARD" | "UPI" | "GATEWAY";

export default function NewOrderPage({ 
  basePath = "/client-admin", 
  loginPath = "/client-admin/login" 
}: { 
  basePath?: string;
  loginPath?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const orderIdParam = searchParams.get("orderId");
  // Draft deep links: ?orderType=DINE_IN&tableId=… opens the menu with nothing created yet;
  // the order is only created when the first items are sent.
  const draftTypeParam = ((): OrderType | null => {
    const t = searchParams.get("orderType");
    return t === "DINE_IN" || t === "TAKEAWAY" || t === "DELIVERY" ? t : null;
  })();
  const draftTableParam = searchParams.get("tableId");
  const initialStepParam = parseInt(searchParams.get("step") || "");
  const [step, setStep] = useState<1 | 2 | 3 | 4>(
    orderIdParam || draftTypeParam
      ? ((initialStepParam >= 1 && initialStepParam <= 4 ? initialStepParam : 2) as 1 | 2 | 3 | 4)
      : 1
  );
  // An existing order is being fetched: show a loader, not the empty wizard
  const [loadingOrder, setLoadingOrder] = useState<boolean>(!!orderIdParam);
  
  // Step 1: Customer Information
  const [orderType, setOrderType] = useState<OrderType>(draftTypeParam ?? "TAKEAWAY");
  const [customerName, setCustomerName] = useState<string>("");
  const [selectedTableId, setSelectedTableId] = useState<string | null>(draftTableParam);
  const [orderNotes, setOrderNotes] = useState<string>("");
  
  // Step 2: Select Menu
  const [categoryId, setCategoryId] = useState<string>("all");
  const [query, setQuery] = useState<string>("");
  const [rawMenuItems, setMenuItems] = useState<MenuItemResponse[]>([]);
  const [pricingEntries, setPricingEntries] = useState<OrderTypePricingEntry[]>([]);
  const [discType, setDiscType] = useState<"FLAT" | "PERCENT">("PERCENT");
  const [discValue, setDiscValue] = useState("");
  const [discReason, setDiscReason] = useState("");
  const [discBusy, setDiscBusy] = useState(false);
  const [discError, setDiscError] = useState<string | null>(null);
  const [categories, setCategories] = useState<MenuCategoryResponse[]>([]);
  const [tables, setTables] = useState<any[]>([]);
  const { selectedOutletId, selectedOutlet, serviceMode, kotEnabled } = useOutlet();
  const [menuLoading, setMenuLoading] = useState(false);
  
  // Step 3 & 4: Order Summary & Payment
  const [cart, setCart] = useState<CartLine[]>([]);
  const [currentOrder, setCurrentOrder] = useState<OrderResponse | null>(null);
  const currentOrderRef = useRef<OrderResponse | null>(null);
  currentOrderRef.current = currentOrder;
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [addingItems, setAddingItems] = useState(false);
  const [billingOrder, setBillingOrder] = useState(false);
  const [processingPayment, setProcessingPayment] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod>("CASH");
  
  // Payment link and iframe state
  const [paymentLink, setPaymentLink] = useState<string | null>(null);
  const [showPaymentIframe, setShowPaymentIframe] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusResponse | null>(null);
  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  
  // Modal state
  const [openAddModalFor, setOpenAddModalFor] = useState<MenuItemResponse | null>(null);
  const [addModalQty, setAddModalQty] = useState<number>(1);
  const [addModalNote, setAddModalNote] = useState<string>("");
  
  // Quick add mode - add item directly without modal
  const [quickAddMode, setQuickAddMode] = usePersistedState<boolean>("fg_pos:quickAdd", true, { storage: "local" });

  // Mobile state
  const [isMobile, setIsMobile] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Detect mobile viewport
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  const outletId = selectedOutletId || "";

  // Auth check
  useEffect(() => {
    const isClientAdmin = loginPath.includes('client-admin');
    const tokenKey = isClientAdmin ? "fg_client_admin_access_token" : "fg_staff_access_token";
    const token = sessionStorage.getItem(tokenKey);
    if (!token) {
      router.push(loginPath);
    }
  }, [router, loginPath]);

  // Load existing order if orderId is provided
  const stepParam = searchParams.get("step");

  useEffect(() => {
    if (orderIdParam) {
      async function loadExistingOrder() {
        try {
          if (!currentOrderRef.current) setLoadingOrder(true);
          const order = await getOrder(orderIdParam!);
          setCurrentOrder(order);
          
          // Use step from URL if provided, otherwise default to 2
          if (stepParam) {
            const parsedStep = parseInt(stepParam);
            if (parsedStep >= 1 && parsedStep <= 4) {
              setStep(parsedStep as 1 | 2 | 3 | 4);
            } else {
              setStep(2);
            }
          } else {
            setStep(2); // Start from select menu
          }
          
          setOrderType(order.orderType as any);
          setSelectedTableId(order.tableId);
          setOrderNotes(order.notes || "");
        } catch (err) {
          console.error("Failed to load existing order:", err);
          router.push(orderEntryExitPath(basePath));
        } finally {
          setLoadingOrder(false);
        }
      }
      loadExistingOrder();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderIdParam, router]);
  // Fetch menu categories
  useEffect(() => {
    if (!selectedOutletId) return;
    async function fetchCategories() {
      try {
        const data = await listMenuCategories(outletId);
        setCategories(data || []);
      } catch (err) {
        console.error("Failed to fetch categories:", err);
      }
    }
    fetchCategories();
  }, [outletId]);

  // Fetch menu items
  useEffect(() => {
    if (!outletId) return;
    async function fetchMenuItems() {
      try {
        setMenuLoading(true);
        const params: { status?: string; categoryId?: string } = { status: "ACTIVE" };
        if (categoryId && categoryId !== "all") {
          params.categoryId = categoryId;
        }
        if (!selectedOutletId) return;
        const data = await listMenuItems(selectedOutletId, params);
        setMenuItems(data || []);
      } catch (err) {
        console.error("Failed to fetch menu items:", err);
      } finally {
        setMenuLoading(false);
      }
    }
    fetchMenuItems();
  }, [selectedOutletId, categoryId]);

  // Fetch tables for Dine In
  useEffect(() => {
    if (!selectedOutletId || orderType !== "DINE_IN") return;
    async function fetchTables() {
      try {
        if(!selectedOutletId) return;
        const data = await listTables(selectedOutletId);
        setTables(data || []);
      } catch (err) {
        console.error("Failed to fetch tables:", err);
      }
    }
    fetchTables();
  }, [selectedOutletId, orderType]);

  // Keep ?orderId=&step= in the URL in sync so a refresh stays on the same step.
  useEffect(() => {
    if (!currentOrder?.id || typeof window === "undefined") return;
    const u = new URL(window.location.href);
    if (u.searchParams.get("orderId") === currentOrder.id && u.searchParams.get("step") === String(step)) return;
    u.searchParams.set("orderId", currentOrder.id);
    u.searchParams.delete("orderType");
    u.searchParams.delete("tableId");
    u.searchParams.set("step", String(step));
    window.history.replaceState(window.history.state, "", u.toString());
  }, [currentOrder?.id, step]);

  // Default order type from the outlet's service mode (new orders only)
  useEffect(() => {
    if (orderIdParam || draftTypeParam) return;
    setOrderType(serviceMode === "FINE_DINE" ? "DINE_IN" : "TAKEAWAY");
  }, [serviceMode, orderIdParam, draftTypeParam]);

  // Same page, new draft link (e.g. the next counter order after a QSR payment)
  useEffect(() => {
    if (orderIdParam || !draftTypeParam || currentOrderRef.current) return;
    setOrderType(draftTypeParam);
    setSelectedTableId(draftTableParam);
    setStep(2);
  }, [orderIdParam, draftTypeParam, draftTableParam]);

  // Fetch per-order-type price overrides (empty when the feature is disabled)
  useEffect(() => {
    if (!selectedOutletId) return;
    getOrderTypePricing(selectedOutletId)
      .then((res) => setPricingEntries(res?.enabled ? res.entries : []))
      .catch(() => setPricingEntries([]));
  }, [selectedOutletId]);

  // Menu as seen for the current order type: overridden prices applied, hidden items removed
  const menuItems = useMemo(() => {
    if (pricingEntries.length === 0) return rawMenuItems;
    const byKey = new Map(pricingEntries.map((e) => [`${e.menuItemId}:${e.orderType}`, e]));
    return rawMenuItems
      .filter((m) => byKey.get(`${m.id}:${orderType}`)?.available !== false)
      .map((m) => {
        const o = byKey.get(`${m.id}:${orderType}`);
        return o && o.price != null ? { ...m, basePrice: Number(o.price) } : m;
      });
  }, [rawMenuItems, pricingEntries, orderType]);

  const filteredMenu = useMemo(() => {
    const q = query.trim().toLowerCase();
    return menuItems.filter((m) => {
      const matchesQuery = !q || m.name.toLowerCase().includes(q);
      return matchesQuery;
    });
  }, [menuItems, query]);

  // Cancelled lines stay on the server for the record but are not shown or counted in the UI.
  const visibleItems = useMemo(
    () => (currentOrder?.items ?? []).filter((i) => i.status !== "CANCELLED"),
    [currentOrder]
  );
  const discountAmount = Number(currentOrder?.discountTotal ?? 0);

  const subTotal = useMemo(() => {
    const cartSubTotal = cart.reduce((sum, line) => {
      return sum + Number(line.menuItem.basePrice) * line.qty;
    }, 0);
    const existingSubTotal = currentOrder ? Number(currentOrder.subtotal) : 0;
    return cartSubTotal + existingSubTotal;
  }, [cart, currentOrder]);

  const tax = useMemo(() => {
    // For cart items, estimate 12% tax. For existing items, use backend value.
    const cartSubTotal = cart.reduce((sum, line) => {
      return sum + Number(line.menuItem.basePrice) * line.qty;
    }, 0);
    const cartTax = cartSubTotal * 0.0;
    const existingTax = currentOrder ? Number(currentOrder.taxTotal) : 0;
    return cartTax + existingTax;
  }, [cart, currentOrder]);

  const total = useMemo(() => Math.max(0, subTotal + tax - discountAmount), [subTotal, tax, discountAmount]);

  const canContinueFromStep1 = orderType && (orderType !== "DINE_IN" || selectedTableId);
  const hasExistingItems = !!currentOrder && visibleItems.length > 0;
  const canContinueFromStep2 = cart.length > 0 || hasExistingItems;

  const [removingItemId, setRemovingItemId] = useState<string | null>(null);
  const handleRemoveExistingItem = async (itemId: string) => {
    if (!currentOrder || removingItemId) return;
    try {
      setRemovingItemId(itemId);
      const updated = await cancelOrderItem(currentOrder.id, itemId);
      setCurrentOrder(updated);
    } catch (err: any) {
      dialog.alert(err?.message || "Could not remove the item");
    } finally {
      setRemovingItemId(null);
    }
  };

  const handleApplyDiscount = async (remove = false) => {
    if (!currentOrder) return;
    const n = remove ? 0 : Number(discValue);
    if (!remove && (!Number.isFinite(n) || n <= 0)) { setDiscError("Enter a discount greater than 0"); return; }
    if (!remove && !discReason.trim()) { setDiscError("A reason is required"); return; }
    try {
      setDiscBusy(true);
      setDiscError(null);
      const updated = await applyOrderDiscount(currentOrder.id, discType, n, discReason.trim());
      setCurrentOrder(updated);
      if (remove) { setDiscValue(""); setDiscReason(""); }
    } catch (err: any) {
      setDiscError(err?.message || "Could not apply the discount");
    } finally {
      setDiscBusy(false);
    }
  };

  const resetOrder = () => {
    setCart([]);
    setCurrentOrder(null);
    setStep(1);
  };

  const addLine = (menuItem: MenuItemResponse, qty: number, note?: string) => {
    setCart((prev) => {
      // Lines merge by item + note, so "Latte" and "Latte (no sugar)" stay separate kitchen lines.
      const existingIdx = prev.findIndex((p) => p.menuItem.id === menuItem.id && (p.note ?? "") === (note ?? ""));
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = { ...next[existingIdx], qty: next[existingIdx].qty + qty };
        return next;
      }
      return [...prev, { menuItem, qty, note }];
    });
  };

  // Stepping a line below 1 removes it (the usual POS behaviour) instead of silently stopping at 1.
  const updateLineQty = (lineIndex: number, delta: number) => {
    setCart((prev) => {
      const target = prev[lineIndex];
      if (!target) return prev;
      const newQty = target.qty + delta;
      if (newQty < 1) return prev.filter((_, i) => i !== lineIndex);
      const next = [...prev];
      next[lineIndex] = { ...target, qty: newQty };
      return next;
    });
  };

  const updateLineNote = (lineIndex: number, note: string) => {
    setCart((prev) => prev.map((l, i) => (i === lineIndex ? { ...l, note: note || undefined } : l)));
  };

  // Menu-card "−": takes one off the most recently added line of that item.
  const decrementItem = (menuItemId: string) => {
    const idx = cart.map((l) => l.menuItem.id).lastIndexOf(menuItemId);
    if (idx >= 0) updateLineQty(idx, -1);
  };

  const [cashTendered, setCashTendered] = useState("");
  const [showDiscount, setShowDiscount] = useState(false);
  const [editingNoteIdx, setEditingNoteIdx] = useState<number | null>(null);
  const cartQtyById = useMemo(() => {
    const m = new Map<string, number>();
    cart.forEach((l) => m.set(l.menuItem.id, (m.get(l.menuItem.id) ?? 0) + l.qty));
    return m;
  }, [cart]);

  const removeLine = (lineIndex: number) => {
    setCart((prev) => prev.filter((_, i) => i !== lineIndex));
  };

  const [flashId, setFlashId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = (id: string) => {
    setFlashId(id);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashId(null), 700);
  };

  const openAddModal = (menuItem: MenuItemResponse) => {
    if (quickAddMode) {
      // Quick add - add directly without modal
      addLine(menuItem, 1);
      flash(menuItem.id);
    } else {
      setOpenAddModalFor(menuItem);
      setAddModalQty(1);
      setAddModalNote("");
    }
  };

  // Always opens the quantity + note dialog, whatever the Quick Add setting
  const openCustomize = (menuItem: MenuItemResponse) => {
    setOpenAddModalFor(menuItem);
    setAddModalQty(1);
    setAddModalNote("");
  };

  const quickAddWithQty = (menuItem: MenuItemResponse, qty: number) => {
    addLine(menuItem, qty);
  };

  const confirmAddFromModal = () => {
    if (!openAddModalFor) return;
    addLine(openAddModalFor, addModalQty, addModalNote || undefined);
    setOpenAddModalFor(null);
  };
  
  // "/" jumps to the item search from anywhere on the menu step (unless already typing in a field).
  useEffect(() => {
    if (step !== 2) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      (document.querySelector('input[placeholder*="Search items"]') as HTMLInputElement | null)?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  // Auto-focus search on mount
  useEffect(() => {
    if (step === 2) {
      const searchInput = document.querySelector('input[placeholder*="Search items"]') as HTMLInputElement;
      searchInput?.focus();
    }
  }, [step]);

  const handleCreateOrder = async () => {
    if (!selectedOutletId) return;
    
    try {
      setCreatingOrder(true);
      
      // Create order
      const orderTypeStr = orderType === "DINE_IN" ? "DINE_IN" : orderType === "TAKEAWAY" ? "TAKEAWAY" : "DELIVERY";
      const orderData = await createOrder({
        orderType: orderTypeStr,
        tableId: orderType === "DINE_IN" ? selectedTableId || undefined : undefined,
        customerName: customerName || undefined,
        notes: orderNotes || undefined,
      }, selectedOutletId);
      
      setCurrentOrder(orderData);
      setStep(2);
    } catch (err: any) {
      dialog.alert(err?.message || "Failed to create order");
      console.error("Failed to create order:", err);
    } finally {
      setCreatingOrder(false);
      setAddingItems(false);
    }
  };

  // Step 2 -> Step 3: add the cart lines to the order. Lines are removed from the cart as soon as the
  // server has them, so going back and forward can never add an item twice, and a failure stops here
  // (instead of silently continuing with a half-filled order).
  // Dine-in orders go to the kitchen from OPEN; takeaway/delivery can only be sent after payment
  // KOT outlets run every order type through the kitchen: create -> Print KOT -> serve -> bill & print -> pay
  const sendsKot = kotEnabled;
  const justReview = cart.length === 0 && hasExistingItems; // nothing new to send: just move on to billing
  const proceedLabel = justReview ? "Continue to Review" : sendsKot ? "Print KOT" : currentOrder ? "Continue to Summary" : "Create order";

  const [reprinting, setReprinting] = useState(false);
  const reprintKot = async () => {
    if (!currentOrder) return;
    setReprinting(true);
    try {
      await printKotForOrder(currentOrder, { outletName: selectedOutlet?.name, reprint: true });
    } catch (e: any) {
      dialog.alert(e?.message || "The KOT did not print");
    } finally {
      setReprinting(false);
    }
  };

  const [reprintingBill, setReprintingBill] = useState(false);
  const reprintBill = async () => {
    if (!currentOrder) return;
    setReprintingBill(true);
    try {
      await printBillForOrder(currentOrder, { outletName: selectedOutlet?.name });
    } catch (e: any) {
      dialog.alert(e?.message || "The bill did not print");
    } finally {
      setReprintingBill(false);
    }
  };

  // Reprint is always available once an order has items (the outlet's KOT flag only controls auto-print)
  const kotButtons = currentOrder && visibleItems.length > 0 ? (
    <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 16, marginTop: 12, flexWrap: "wrap" }}>
      <button type="button" onClick={reprintKot} disabled={reprinting}
        style={{ display: "inline-flex", gap: 8, alignItems: "center", padding: "9px 16px", borderRadius: 12, border: "1px solid var(--primary)", background: "var(--primary-light)", color: "var(--primary)", fontSize: 13, fontWeight: 700, cursor: reprinting ? "wait" : "pointer" }}>
        {reprinting ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />} Print KOT
      </button>
      {(currentOrder.status === "BILLED" || currentOrder.status === "PAID") && (
        <button type="button" onClick={reprintBill} disabled={reprintingBill}
          style={{ display: "inline-flex", gap: 8, alignItems: "center", padding: "9px 16px", borderRadius: 12, border: "1px solid var(--component-border)", background: "var(--bg-surface)", color: "var(--text-primary)", fontSize: 13, fontWeight: 700, cursor: reprintingBill ? "wait" : "pointer" }}>
          {reprintingBill ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />} Print bill
        </button>
      )}
      <KotPrinterSettings outletName={selectedOutlet?.name} />
    </div>
  ) : null;

  const handleProceedToSummary = async () => {
    if (cart.length === 0 && hasExistingItems) { setStep(3); return; }
    if (!selectedOutletId || cart.length === 0) return;

    // Choosing a printer needs a fresh click, so do it before any network call
    if (sendsKot && getPrinterPrefs().mode === "thermal" && serialSupported() && (await grantedPorts()).length === 0) {
      try {
        if (!(await choosePrinter())) return;
      } catch (e: any) {
        dialog.alert(e?.message || "Could not open the printer chooser");
        return;
      }
    }

    const remaining = [...cart];
    const ticketLines = cart.map((l) => ({ name: l.menuItem.name, qty: l.qty, note: l.note }));
    let latest: OrderResponse | null = null;
    try {
      setAddingItems(true);
      // Draft: the order doesn't exist until now
      let order = currentOrder;
      if (!order) {
        order = await createOrder({
          orderType,
          tableId: orderType === "DINE_IN" ? selectedTableId || undefined : undefined,
          customerName: customerName || undefined,
          notes: orderNotes || undefined,
        }, selectedOutletId);
        setCurrentOrder(order);
      }
      while (remaining.length > 0) {
        const line = remaining[0];
        const updated = await addOrderItem(order.id, {
          itemId: line.menuItem.id,
          qty: line.qty,
        });
        remaining.shift();
        latest = updated;
        setCurrentOrder(updated);
        setCart([...remaining]);
      }

      // Kitchen ticket: first round moves the order to KOT_SENT; later rounds only print the new items
      if (sendsKot && latest) {
        let sent: OrderResponse = latest;
        if (sent.status === "OPEN") {
          try {
            sent = await updateOrderStatus(sent.id, "KOT_SENT");
            setCurrentOrder(sent);
          } catch (e: any) {
            dialog.alert(`The order was created but could not be sent to the kitchen: ${e?.message || "request failed"}`);
          }
        }
        try {
          await printKot({
            outletName: selectedOutlet?.name,
            orderRef: sent.id.slice(-4).toUpperCase(),
            table: tables.find((t) => t.id === (sent.tableId ?? selectedTableId))?.tableCode ?? null,
            orderType: TYPE_LABEL[sent.orderType] ?? sent.orderType,
            lines: ticketLines,
            notes: sent.notes,
          });
        } catch (e: any) {
          dialog.alert(`The order was sent to the kitchen, but the KOT did not print: ${e?.message || "printer error"}\nUse "Reprint KOT" on the next screen once the printer is ready.`);
        }
      }
      setStep(3);
    } catch (err: any) {
      dialog.alert(
        `Could not add "${remaining[0]?.menuItem.name ?? "an item"}": ${err?.message || "request failed"}.\n` +
        `Items already sent are kept on the order; the rest are still in your cart. Please try again.`
      );
      console.error("Failed to add items:", err);
    } finally {
      setAddingItems(false);
    }
  };

  // Step 3 -> Step 4: Bill order
  const handleProceedToPayment = async () => {
    if (!currentOrder) return;
    
    try {
      setBillingOrder(true);
      const billedOrder = await billOrder(currentOrder.id);
      setCurrentOrder(billedOrder);
      if (kotEnabled) {
        try {
          await printBillForOrder(billedOrder, { outletName: selectedOutlet?.name });
        } catch (e: any) {
          dialog.alert(`The bill was generated, but it did not print: ${e?.message || "printer error"}\nUse "Print bill" on this screen once the printer is ready.`);
        }
      }
      setStep(4);
    } catch (err: any) {
      dialog.alert(err?.message || "Failed to bill order");
      console.error("Failed to bill order:", err);
    } finally {
      setBillingOrder(false);
    }
  };

  // Review step on a KOT outlet: first press sends the KOT, then the button becomes "Bill & Print"
  const reviewNeedsKot = kotEnabled && currentOrder?.status === "OPEN";
  const handleReviewPrimary = async () => {
    if (!currentOrder) return;
    if (!reviewNeedsKot) { await handleProceedToPayment(); return; }
    try {
      setBillingOrder(true);
      const sent = await updateOrderStatus(currentOrder.id, "KOT_SENT");
      setCurrentOrder(sent);
      try {
        await printKotForOrder(sent, { outletName: selectedOutlet?.name });
      } catch (e: any) {
        dialog.alert(`The order was sent to the kitchen, but the KOT did not print: ${e?.message || "printer error"}\nUse "Print KOT" below once the printer is ready.`);
      }
    } catch (e: any) {
      dialog.alert(e?.message || "Could not send the order to the kitchen");
    } finally {
      setBillingOrder(false);
    }
  };

  // Step 4: Process payment
  const handleProcessPayment = async () => {
    if (!currentOrder) return;
    
    try {
      setProcessingPayment(true);
      
      // For GATEWAY payments, create payment link and show iframe
      if (selectedPaymentMethod === "GATEWAY") {
        const idempotencyKey = `payment-link-${currentOrder.id}-${Date.now()}`;
        const linkResponse = await createPaymentLink(currentOrder.id, idempotencyKey);
        
        if (linkResponse.paymentLink) {
          setPaymentLink(linkResponse.paymentLink);
          setShowPaymentIframe(true);
          window.open(linkResponse.paymentLink, "_blank");
          startPaymentStatusPolling(currentOrder.id);
        } else {
          // If no payment link, fallback to regular payment flow
          // Some gateways might not provide payment links
          dialog.alert("Payment link not available. Please try a different payment method.");
          setProcessingPayment(false);
        }
      } else {
        // For non-gateway payments (CASH, CARD, UPI), use regular payment flow
        // Stable per order and amount: a retry or double click replays the same payment instead of charging twice.
        const idempotencyKey = `payment-${currentOrder.id}-${Number(currentOrder.grandTotal).toFixed(2)}`;
        const paymentInput: PaymentCreateInput = {
          method: selectedPaymentMethod,
          amount: Number(currentOrder.grandTotal),
        };
        
        await payOrder(currentOrder.id, paymentInput, idempotencyKey);
        
        if (serviceMode === "QSR") {
          // QSR has no separate "send to kitchen" step: fire the ticket as soon as it is paid.
          if (currentOrder.orderType !== "DINE_IN") {
            try {
              await updateOrderStatus(currentOrder.id, "KOT_SENT");
            } catch (e) {
              console.error("Could not send the order to the kitchen:", e);
            }
          }
          // QSR: start the next counter order right here. The route is the same page, so the
          // component is not remounted: reset local state explicitly and drop ?orderId=.
          resetOrder();
          setCustomerName("");
          setOrderNotes("");
          setSelectedTableId(null);
          setPaymentLink(null);
          setShowPaymentIframe(false);
          setPaymentStatus(null);
          setProcessingPayment(false);
          // Counter flow: open the next takeaway order straight on the menu, like "+ New order" on /pos.
          router.replace(`${basePath}/orders/new?orderType=TAKEAWAY&step=2`);
        } else {
          router.push(orderEntryExitPath(basePath));
        }
      }
    } catch (err: any) {
      dialog.alert(err?.message || "Failed to process payment");
      console.error("Failed to process payment:", err);
      setProcessingPayment(false);
    }
  };

  // Start polling for payment status
  const startPaymentStatusPolling = (orderId: string) => {
    // Clear any existing polling
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
    }

    // Poll every 2 seconds
    const interval = setInterval(async () => {
      try {
        const status = await getPaymentStatus(orderId);
        setPaymentStatus(status);

        // Check if payment is completed (success or failure)
        if (status.transactionStatus === "CAPTURED" || 
            status.transactionStatus === "FAILED" ||
            status.orderStatus === "PAID") {
          stopPaymentStatusPolling();
          
          // Close iframe after a short delay
          setTimeout(() => {
            setShowPaymentIframe(false);
            setPaymentLink(null);
            
            if (status.transactionStatus === "CAPTURED" || status.orderStatus === "PAID") {
              // Payment successful
              dialog.alert("Payment successful!");
              router.push(orderEntryExitPath(basePath));
            } else {
              // Payment failed
              dialog.alert("Payment failed. Please try again.");
              setProcessingPayment(false);
            }
          }, 1000);
        }
      } catch (err) {
        console.error("Failed to check payment status:", err);
      }
    }, 2000);

    pollingIntervalRef.current = interval;
  };

  // Stop polling for payment status
  const stopPaymentStatusPolling = () => {
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }
  };

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
      }
    };
  }, []);

  const ORDER_TYPE_LABEL: Record<string, string> = { DINE_IN: "Dine in", TAKEAWAY: "Takeaway", DELIVERY: "Delivery" };
  const stepperTable = tables.find((t) => t.id === (currentOrder?.tableId ?? selectedTableId))?.tableCode;
  const stepperItemCount = visibleItems.reduce((n, i) => n + Number(i.qty), 0) + cart.reduce((n, l) => n + l.qty, 0);
  const stepperItems = [
    { num: 1, label: "Order type", sub: step > 1 ? [ORDER_TYPE_LABEL[orderType] ?? "", stepperTable].filter(Boolean).join(" · ") : "" },
    { num: 2, label: "Items", sub: step > 2 || (step === 2 && stepperItemCount > 0) ? `${stepperItemCount} item${stepperItemCount === 1 ? "" : "s"}` : "" },
    { num: 3, label: "Review", sub: step > 3 ? `₹${total.toFixed(0)}` : "" },
    { num: 4, label: "Payment", sub: "" },
  ];

  const getStepTitle = () => {
    switch (step) {
      case 1:
        return "Customer Information";
      case 2:
        return "Select Menu";
      case 3:
        return "Order Summary";
      case 4:
        return "Payment";
      default:
        return "";
    }
  };

  const getBreadcrumbTrail = () => {
    const steps = [
      { num: 1, label: "Customer Information" },
      { num: 2, label: "Select Menu" },
      { num: 3, label: "Order Summary" },
      { num: 4, label: "Payment" },
    ];
    return steps;
  };

  if (loadingOrder && !currentOrder) {
    return (
      <div className={styles.pageWrap} style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh" }}>
        <Loader2 size={28} style={{ animation: "spin 1s linear infinite", color: "var(--primary)" }} />
      </div>
    );
  }

  return (
    <div className={styles.pageWrap}>
      <div className={styles.topHeader}>
        <button
          className={styles.backBtn}
          onClick={() => {
            if (step > 1) setStep((s) => (s - 1) as 1 | 2 | 3 | 4);
            else router.push(orderEntryExitPath(basePath));
          }}
          aria-label="Back"
        >
          <ArrowLeft size={18} />
        </button>

        <div className={styles.stepper} role="list" aria-label="Order progress">
          {stepperItems.map((st, idx) => {
            const state = step === st.num ? "active" : step > st.num ? "done" : "todo";
            const clickable = state === "done" && !(st.num === 1 && currentOrder) && currentOrder?.status !== "PAID";
            return (
              <React.Fragment key={st.num}>
                {idx > 0 && <span className={cn(styles.stepLine, step > st.num - 1 && styles.stepLineDone)} aria-hidden />}
                <button
                  type="button"
                  role="listitem"
                  aria-current={state === "active" ? "step" : undefined}
                  disabled={!clickable}
                  onClick={() => clickable && setStep(st.num as 1 | 2 | 3 | 4)}
                  className={cn(styles.stepItem, state === "active" && styles.stepActive, state === "done" && styles.stepDone)}
                >
                  <span className={styles.stepDot}>{state === "done" ? <Check size={13} strokeWidth={3} /> : st.num}</span>
                  <span className={styles.stepText}>
                    <span className={styles.stepLabel}>{st.label}</span>
                    {st.sub && <span className={styles.stepSub}>{st.sub}</span>}
                  </span>
                </button>
              </React.Fragment>
            );
          })}
        </div>

        <button className={styles.closeBtn} onClick={() => router.push(orderEntryExitPath(basePath))} aria-label="Close">
          <X size={18} />
        </button>
      </div>

      {/* Step 1 on a dine-in outlet: pick the table like on the POS page; picking one moves on to the menu */}
      {step === 1 && serviceMode === "FINE_DINE" && !currentOrder && selectedOutletId && (
        <TablePicker
          outletId={selectedOutletId}
          onPickVacant={(tableId) => { setOrderType("DINE_IN"); setSelectedTableId(tableId); setStep(2); }}
          onPickRunning={(orderId) => router.push(`${basePath}/orders/new?orderId=${orderId}&step=2`)}
        />
      )}

      {/* Step 1: Customer Information */}
      {step === 1 && !(serviceMode === "FINE_DINE" && !currentOrder) && (
        <div className={styles.centerStage} style={{ display: "flex", justifyContent: "center", ...(!isMobile ? { padding: "40px 20px" } : {}) }}>
          <div className={styles.orderInfoCard} style={{
            width: isMobile ? "100%" : "min(600px, 95vw)",
            background: "var(--bg-surface)",
            border: "1px solid var(--border-light)",
            borderRadius: isMobile ? 18 : 24,
            padding: isMobile ? "20px 16px" : 32,
            boxShadow: "var(--shadow-md)",
          }}>
            <div style={{ textAlign: "center", fontSize: isMobile ? 22 : 26, fontWeight: 800, marginBottom: isMobile ? 20 : 28, color: "var(--text-primary)" }}>Order Information</div>

            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-secondary)", marginBottom: 12 }}>Order Type</div>
            <div className={styles.typeGrid} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)", gap: isMobile ? 10 : 16, marginBottom: isMobile ? 16 : 24 }}>
              {[
                { value: "DINE_IN", label: "Dine In", icon: "🍽️" },
                { value: "TAKEAWAY", label: "Take Away", icon: "🥡" },
                { value: "DELIVERY", label: "Delivery", icon: "🚚" },
              ].map((type) => (
                <button
                  key={type.value}
                  onClick={() => setOrderType(type.value as OrderType)}
                  style={{
                    borderRadius: isMobile ? 14 : 16,
                    border: `2px solid ${orderType === type.value ? "var(--primary)" : "var(--component-border)"}`,
                    background: orderType === type.value ? "rgba(139, 92, 246, 0.05)" : "var(--bg-surface)",
                    padding: isMobile ? "14px 12px" : "20px 16px",
                    display: "flex",
                    flexDirection: isMobile ? "row" as const : "column" as const,
                    alignItems: "center",
                    gap: 8,
                    fontWeight: 700,
                    color: orderType === type.value ? "var(--primary)" : "var(--text-secondary)",
                    fontSize: 14,
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                    boxShadow: orderType === type.value ? "0 4px 12px rgba(139, 92, 246, 0.2)" : "none",
                  }}
                  onMouseEnter={(e) => {
                    if (orderType !== type.value) {
                      e.currentTarget.style.borderColor = "var(--component-border-hover)";
                      e.currentTarget.style.background = "var(--bg-secondary)";
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (orderType !== type.value) {
                      e.currentTarget.style.borderColor = "var(--component-border)";
                      e.currentTarget.style.background = "var(--bg-surface)";
                    }
                  }}
                >
                  <span style={{ fontSize: isMobile ? 24 : 32 }}>{type.icon}</span>
                  <span>{type.label}</span>
                </button>
              ))}
            </div>

            {orderType === "DINE_IN" && (
              <>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-secondary)", marginBottom: 12, marginTop: 24 }}>
                  Select Table
                </div>
                <select
                  value={selectedTableId || ""}
                  onChange={(e) => setSelectedTableId(e.target.value || null)}
                  style={{
                    width: "100%",
                    height: 48,
                    borderRadius: 12,
                    border: "1px solid var(--component-border)",
                    padding: "0 16px",
                    outline: "none",
                    background: "var(--component-bg)",
                    fontSize: 14,
                    cursor: "pointer",
                    boxSizing: "border-box",
                    transition: "all 0.2s ease",
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = "var(--primary)";
                    e.currentTarget.style.background = "var(--bg-surface)";
                    e.currentTarget.style.boxShadow = "0 0 0 3px rgba(139, 92, 246, 0.1)";
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = "var(--component-border)";
                    e.currentTarget.style.background = "var(--bg-secondary)";
                    e.currentTarget.style.boxShadow = "none";
                  }}
                >
                  <option value="">-- Select Table --</option>
                  {tables.map((table) => (
                    <option key={table.id} value={table.id}>
                      {table.displayName} ({table.tableCode})
                    </option>
                  ))}
                </select>
              </>
            )}

            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-secondary)", marginBottom: 12, marginTop: 24 }}>
              Customer Name (Optional)
            </div>
            <input
              placeholder="Enter customer name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              style={{
                width: "100%",
                height: 48,
                borderRadius: 12,
                border: "1px solid var(--component-border)",
                padding: "0 16px",
                outline: "none",
                background: "var(--component-bg)",
                fontSize: 14,
                boxSizing: "border-box",
                transition: "all 0.2s ease",
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = "var(--primary)";
                e.currentTarget.style.background = "var(--bg-surface)";
                e.currentTarget.style.boxShadow = "0 0 0 3px rgba(139, 92, 246, 0.1)";
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = "var(--component-border)";
                e.currentTarget.style.background = "var(--bg-secondary)";
                e.currentTarget.style.boxShadow = "none";
              }}
            />

            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-secondary)", marginBottom: 12, marginTop: 24 }}>
              Notes (Optional)
            </div>
            <textarea
              placeholder="Any special instructions..."
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              rows={3}
              style={{
                width: "100%",
                borderRadius: 12,
                border: "1px solid var(--component-border)",
                padding: "12px 16px",
                outline: "none",
                background: "var(--component-bg)",
                fontSize: 14,
                fontFamily: "inherit",
                resize: "vertical",
                boxSizing: "border-box",
                transition: "all 0.2s ease",
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = "var(--primary)";
                e.currentTarget.style.background = "var(--bg-surface)";
                e.currentTarget.style.boxShadow = "0 0 0 3px rgba(139, 92, 246, 0.1)";
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = "var(--component-border)";
                e.currentTarget.style.background = "var(--bg-secondary)";
                e.currentTarget.style.boxShadow = "none";
              }}
            />

            <div style={{ display: "flex", justifyContent: isMobile ? "stretch" : "flex-start", marginTop: isMobile ? 20 : 28 }}>
              <button
                disabled={!canContinueFromStep1 || creatingOrder}
                onClick={() => handleCreateOrder()}
                style={{
                  height: 52,
                  padding: "0 28px",
                  borderRadius: 14,
                  background: !canContinueFromStep1 || creatingOrder
                    ? "var(--component-border)"
                    : "linear-gradient(135deg, var(--primary) 0%, var(--primary) 100%)",
                  color: !canContinueFromStep1 || creatingOrder ? "var(--text-tertiary)" : "white",
                  fontWeight: 700,
                  fontSize: 15,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10,
                  boxShadow: !canContinueFromStep1 || creatingOrder
                    ? "none"
                    : "0 4px 14px rgba(139, 92, 246, 0.35)",
                  border: "none",
                  cursor: !canContinueFromStep1 || creatingOrder ? "not-allowed" : "pointer",
                  transition: "all 0.2s ease",
                  width: isMobile ? "100%" : "auto",
                }}
                onMouseEnter={(e) => {
                  if (canContinueFromStep1 && !creatingOrder) {
                    e.currentTarget.style.transform = "translateY(-2px)";
                    e.currentTarget.style.boxShadow = "0 6px 20px rgba(139, 92, 246, 0.45)";
                  }
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = !canContinueFromStep1 || creatingOrder
                    ? "none"
                    : "0 4px 14px rgba(139, 92, 246, 0.35)";
                }}
              >
                {creatingOrder ? (
                  <><Loader2 size={18} className="animate-spin" /> Creating...</>
                ) : (
                  <>Continue <ArrowRight size={18} /></>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 2: Select Menu */}
      {step === 2 && (
        <div className={styles.twoCol} style={{ marginTop: isMobile ? 12 : 20 }}>
          <div className={styles.leftPanel}>
            <div className={styles.categorySearchRow} style={{
              paddingBottom: 16,
              borderBottom: "1px solid var(--bg-tertiary)",
              marginBottom: 16,
            }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 10, fontWeight: 700, fontSize: 16 }}>
                <Boxes size={20} style={{ color: "var(--primary)" }} />
                <span>Menu List</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={quickAddMode}
                  onClick={() => setQuickAddMode((v) => !v)}
                  title="On: tapping an item adds one straight away. Off: tapping asks for quantity and a note."
                  style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px 6px 8px", borderRadius: 999, border: `1px solid ${quickAddMode ? "var(--primary)" : "var(--component-border)"}`, background: quickAddMode ? "rgba(139, 92, 246, 0.12)" : "var(--bg-surface)", color: quickAddMode ? "var(--primary)" : "var(--text-secondary)", fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}
                >
                  <span aria-hidden style={{ width: 28, height: 16, borderRadius: 8, background: quickAddMode ? "var(--primary)" : "var(--component-border)", position: "relative", flexShrink: 0 }}>
                    <span style={{ position: "absolute", top: 2, left: quickAddMode ? 14 : 2, width: 12, height: 12, borderRadius: "50%", background: "#fff", transition: "left 0.15s ease" }} />
                  </span>
                  Quick add {quickAddMode ? "on" : "off"}
                </button>
                <div className={styles.panelSearch} style={{
                  position: "relative",
                  flex: 1,
                  ...(isMobile ? { minWidth: 0, width: "100%" } : { minWidth: 280, maxWidth: 400 }),
                }}>
                  <Search size={18} style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: "var(--text-tertiary)", pointerEvents: "none" }} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search items — Enter adds top match, / to focus"
                    onKeyDown={(e) => {
                      if (e.key === "Escape") { setQuery(""); return; }
                      if (e.key === "Enter") {
                        const first = filteredMenu.find((m) => m.status === "ACTIVE");
                        if (first && query.trim()) { e.preventDefault(); addLine(first, 1); setQuery(""); }
                      }
                    }}
                    style={{
                      width: "100%",
                      padding: "12px 14px 12px 44px",
                      borderRadius: 12,
                      border: "1px solid var(--component-border)",
                      background: "var(--component-bg)",
                      fontSize: 14,
                      outline: "none",
                      boxSizing: "border-box",
                      transition: "all 0.2s ease",
                    }}
                    onFocus={(e) => {
                      e.currentTarget.style.borderColor = "var(--primary)";
                      e.currentTarget.style.background = "var(--bg-surface)";
                      e.currentTarget.style.boxShadow = "0 0 0 3px rgba(139, 92, 246, 0.1)";
                    }}
                    onBlur={(e) => {
                      e.currentTarget.style.borderColor = "var(--component-border)";
                      e.currentTarget.style.background = "var(--bg-secondary)";
                      e.currentTarget.style.boxShadow = "none";
                    }}
                  />
                </div>
              </div>
            </div>

            <div style={{
              display: "flex",
              gap: 10,
              overflowX: "auto",
              paddingBottom: 16,
              marginBottom: 16,
              scrollbarWidth: "thin",
            }}>
              <button
                onClick={() => setCategoryId("all")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "10px 16px",
                  borderRadius: 20,
                  border: `1px solid ${categoryId === "all" ? "rgba(139, 92, 246, 0.3)" : "var(--border-light)"}`,
                  background: categoryId === "all" ? "rgba(139, 92, 246, 0.12)" : "var(--bg-surface)",
                  color: categoryId === "all" ? "var(--primary)" : "var(--text-secondary)",
                  fontWeight: 700,
                  fontSize: 13,
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                  transition: "all 0.2s ease",
                }}
                onMouseEnter={(e) => {
                  if (categoryId !== "all") {
                    e.currentTarget.style.background = "var(--bg-secondary)";
                  }
                }}
                onMouseLeave={(e) => {
                  if (categoryId !== "all") {
                    e.currentTarget.style.background = "var(--bg-surface)";
                  }
                }}
              >
                <span>All</span>
                <span style={{
                  minWidth: 26,
                  height: 20,
                  padding: "0 8px",
                  borderRadius: 20,
                  background: categoryId === "all" ? "var(--primary)" : "rgba(100, 116, 139, 0.12)",
                  color: categoryId === "all" ? "white" : "var(--text-secondary)",
                  fontSize: 11,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}>
                  {menuItems.length}
                </span>
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setCategoryId(cat.id)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "10px 16px",
                    borderRadius: 20,
                    border: `1px solid ${categoryId === cat.id ? "rgba(139, 92, 246, 0.3)" : "var(--border-light)"}`,
                    background: categoryId === cat.id ? "rgba(139, 92, 246, 0.12)" : "var(--bg-surface)",
                    color: categoryId === cat.id ? "var(--primary)" : "var(--text-secondary)",
                    fontWeight: 700,
                    fontSize: 13,
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                  onMouseEnter={(e) => {
                    if (categoryId !== cat.id) {
                      e.currentTarget.style.background = "var(--bg-secondary)";
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (categoryId !== cat.id) {
                      e.currentTarget.style.background = "var(--bg-surface)";
                    }
                  }}
                >
                  <span>{cat.name}</span>
                </button>
              ))}
            </div>

            {menuLoading ? (
              <div style={{ display: "flex", justifyContent: "center", padding: "40px" }}>
                <Loader2 size={32} className="animate-spin" />
              </div>
            ) : (
              <div className={styles.mobileMenuGrid}>
                {filteredMenu.map((item) => {
                  const inCart = cartQtyById.get(item.id) ?? 0;
                  const available = item.status === "ACTIVE";
                  const stepBtn: React.CSSProperties = { width: 30, height: 30, borderRadius: 8, border: "none", background: "var(--primary)", color: "white", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" };
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={available ? 0 : -1}
                      aria-disabled={!available}
                      aria-label={`${item.name}, ₹${Number(item.basePrice).toFixed(0)}${inCart ? `, ${inCart} in order` : ""}`}
                      onClick={() => available && openAddModal(item)}
                      onKeyDown={(e) => {
                        if (available && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openAddModal(item); }
                      }}
                      style={{
                        position: "relative",
                        borderRadius: 14,
                        border: `1.5px solid ${inCart ? "var(--primary)" : "var(--component-border)"}`,
                        overflow: "hidden",
                        background: inCart ? "rgba(139, 92, 246, 0.05)" : "var(--bg-surface)",
                        cursor: available ? "pointer" : "not-allowed",
                        opacity: available ? 1 : 0.55,
                        userSelect: "none",
                        transition: "border-color 0.15s ease, background 0.15s ease",
                      }}
                    >
                      <div style={{ position: "relative", width: "100%", aspectRatio: "1 / 1", background: "var(--bg-tertiary)" }}>
                        {item.images && item.images.length > 0 ? (
                          <Image
                            src={getImageUrl(item.images[0].imageUrl) || ""}
                            alt=""
                            width={480}
                            height={480}
                            style={{ objectFit: "cover", width: "100%", height: "100%", display: "block" }}
                          />
                        ) : (
                          <div style={{ width: "100%", height: "100%", background: "var(--bg-tertiary)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-tertiary)", fontSize: 28, fontWeight: 800 }}>
                            {item.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        {!available && (
                          <div style={{ position: "absolute", top: 8, left: 8, padding: "3px 8px", borderRadius: 20, background: "rgba(239, 68, 68, 0.9)", color: "white", fontSize: 10, fontWeight: 700 }}>Unavailable</div>
                        )}
                        {flashId === item.id && (
                          <div aria-hidden style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(139, 92, 246, 0.35)", color: "#fff", fontSize: 28, fontWeight: 800, pointerEvents: "none" }}>+1</div>
                        )}
                        {inCart > 0 && (
                          <div style={{ position: "absolute", top: 8, right: 8, minWidth: 26, height: 26, padding: "0 7px", borderRadius: 13, background: "var(--primary)", color: "white", fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 6px rgba(0,0,0,0.25)" }}>{inCart}</div>
                        )}
                      </div>
                      <div style={{ padding: isMobile ? 8 : 12 }}>
                        <div style={{ fontSize: isMobile ? 13 : 14, fontWeight: 700, color: "var(--text-primary)", lineHeight: 1.25, minHeight: isMobile ? 32 : 36, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{item.name}</div>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 6, minHeight: 30 }}>
                          <div style={{ fontSize: isMobile ? 14 : 16, fontWeight: 800, color: "var(--primary)" }}>₹{Number(item.basePrice).toFixed(0)}</div>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                            {available && (
                              <button
                                type="button"
                                aria-label={`Quantity and note for ${item.name}`}
                                title="Quantity / note"
                                onClick={() => openCustomize(item)}
                                style={{ width: 30, height: 30, borderRadius: 8, border: "1px solid var(--component-border)", background: "var(--bg-surface)", color: "var(--text-secondary)", fontSize: 16, fontWeight: 800, lineHeight: 1, cursor: "pointer" }}
                              >
                                ⋯
                              </button>
                            )}
                          {available && inCart > 0 ? (
                            <div style={{ display: "inline-flex", gap: 6 }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                              <button aria-label={`Remove one ${item.name}`} onClick={() => decrementItem(item.id)} style={stepBtn}><Minus size={14} /></button>
                              <button aria-label={`Add one ${item.name}`} onClick={() => { addLine(item, 1); flash(item.id); }} style={stepBtn}><Plus size={14} /></button>
                            </div>
                          ) : available ? (
                            <button type="button" aria-label={`Add ${item.name}`} onClick={() => openAddModal(item)} style={{ ...stepBtn, background: "rgba(139, 92, 246, 0.12)", color: "var(--primary)" }}><Plus size={16} /></button>
                          ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className={cn(styles.rightPanel, isMobile && styles.rightPanelMobileHidden)} style={{ position: "sticky", top: 16, ...(isMobile ? {} : { height: "calc(100vh - 176px)", minHeight: 480 }), display: "flex", flexDirection: "column" }}>
            <div style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              paddingBottom: 16,
              borderBottom: "1px solid var(--bg-tertiary)",
              marginBottom: 16,
            }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 10, fontWeight: 700, fontSize: 16 }}>
                <FileText size={20} style={{ color: "var(--primary)" }} />
                <span>Order Details</span>
              </div>
              <button
                onClick={resetOrder}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "8px 14px",
                  borderRadius: 10,
                  border: "1px solid var(--danger-light)",
                  background: "var(--danger-light)",
                  color: "var(--danger)",
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: "pointer",
                  transition: "all 0.2s ease",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.filter = "brightness(0.95)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.filter = "none";
                }}
              >
                <Trash2 size={16} /> Reset
              </button>
            </div>

            <div style={{
              flex: 1,
              minHeight: 0,
              marginTop: 12,
              border: "1px solid var(--component-border)",
              borderRadius: 16,
              background: "var(--component-bg)",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}>
              {cart.length === 0 && (!currentOrder || visibleItems.length === 0) ? (
                <div style={{
                  height: "100%",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: 40,
                  textAlign: "center",
                  color: "var(--text-secondary)",
                }}>
                  <div style={{
                    width: 64,
                    height: 64,
                    borderRadius: 16,
                    border: "1px solid var(--component-border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: 16,
                    background: "var(--bg-surface)",
                  }}>
                    <ShoppingCart size={32} style={{ color: "var(--component-border-hover)" }} />
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text-primary)", marginBottom: 8 }}>No items in cart</div>
                  <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                    Select menu items from the list and add to cart
                  </div>
                </div>
              ) : (
                <div style={{
                  padding: 16,
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                  overflowY: "auto",
                  flex: 1,
                }}>
                  {/* Existing Items */}
                  {currentOrder && visibleItems.length > 0 && (
                    <div style={{ marginBottom: 8 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-tertiary)", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>Existing Items</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {visibleItems.map((item) => (
                          <div key={item.id} style={{ padding: "12px", background: "var(--bg-surface)", borderRadius: 14, border: "1px solid var(--component-border)", display: "grid", gridTemplateColumns: "48px 1fr auto", gap: 12, alignItems: "center" }}>
                            {item.imageUrl ? (
                              <Image
                                src={getImageUrl(item.imageUrl) || ""}
                                alt={item.itemName}
                                width={48}
                                height={48}
                                style={{ objectFit: "cover", borderRadius: 10, border: "1px solid var(--component-border)" }}
                              />
                            ) : (
                              <div style={{ width: 48, height: 48, borderRadius: 10, background: "var(--bg-tertiary)", border: "1px solid var(--component-border)" }} />
                            )}
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)", marginBottom: 2 }}>{item.itemName}</div>
                              <div style={{ fontSize: 11, color: "var(--text-secondary)", fontWeight: 600 }}>Qty: {Number(item.qty)}</div>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span style={{ fontSize: 13, fontWeight: 800, color: "var(--text-primary)" }}>₹{Number(item.lineTotal).toFixed(2)}</span>
                              {item.status === "OPEN" && currentOrder && currentOrder.status !== "PAID" && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveExistingItem(item.id)}
                                  disabled={removingItemId === item.id}
                                  aria-label={`Remove ${item.itemName}`}
                                  title="Remove item"
                                  style={{ width: 28, height: 28, borderRadius: 8, border: "1px solid var(--component-border)", background: "transparent", color: "var(--danger)", cursor: "pointer", lineHeight: 1 }}
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* New Items (Cart) */}
                  {cart.length > 0 && (
                    <div style={{ marginTop: currentOrder && visibleItems.length > 0 ? 8 : 0 }}>
                      {currentOrder && visibleItems.length > 0 && (
                        <div style={{ fontSize: 12, fontWeight: 700, color: "var(--primary)", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>New Items</div>
                      )}
                      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        {cart.map((line, idx) => {
                          const stepBtn: React.CSSProperties = { width: 30, height: 30, borderRadius: 8, background: "var(--bg-tertiary)", display: "flex", alignItems: "center", justifyContent: "center", border: "none", cursor: "pointer", color: "var(--text-secondary)" };
                          const price = Number(line.menuItem.basePrice);
                          return (
                            <div key={`${line.menuItem.id}-${idx}`} style={{ borderRadius: 12, border: "1px solid var(--component-border)", background: "var(--bg-surface)", padding: "10px 12px" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{line.menuItem.name}</div>
                                  <div style={{ fontSize: 11, color: "var(--text-tertiary)", fontWeight: 600 }}>₹{price.toFixed(2)} each</div>
                                </div>
                                <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                  <button onClick={() => updateLineQty(idx, -1)} aria-label={line.qty === 1 ? "Remove item" : "Decrease quantity"} style={{ ...stepBtn, color: line.qty === 1 ? "var(--danger)" : "var(--text-secondary)" }}>
                                    {line.qty === 1 ? <Trash2 size={14} /> : <Minus size={14} />}
                                  </button>
                                  <div style={{ minWidth: 24, textAlign: "center", fontSize: 15, fontWeight: 800, color: "var(--text-primary)" }}>{line.qty}</div>
                                  <button onClick={() => updateLineQty(idx, 1)} aria-label="Increase quantity" style={stepBtn}><Plus size={14} /></button>
                                </div>
                                <div style={{ minWidth: 64, textAlign: "right", fontSize: 14, fontWeight: 800, color: "var(--text-primary)" }}>₹{(price * line.qty).toFixed(2)}</div>
                              </div>
                              {editingNoteIdx === idx || line.note ? (
                                <input
                                  autoFocus={editingNoteIdx === idx}
                                  value={line.note ?? ""}
                                  onChange={(e) => updateLineNote(idx, e.target.value)}
                                  onBlur={() => setEditingNoteIdx(null)}
                                  placeholder="Note for kitchen (e.g. less spicy)"
                                  style={{ marginTop: 8, width: "100%", boxSizing: "border-box", padding: "7px 10px", fontSize: 12, borderRadius: 8, border: "1px solid var(--component-border)", background: "var(--component-bg)", color: "var(--text-primary)", outline: "none" }}
                                />
                              ) : (
                                <button onClick={() => setEditingNoteIdx(idx)} style={{ marginTop: 6, padding: 0, border: "none", background: "transparent", color: "var(--primary)", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>+ Add note</button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div style={{
              marginTop: 4,
              borderRadius: 16,
              border: "1px solid var(--component-border)",
              background: "var(--bg-surface)",
              padding: 10,
            }}>
              <div style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                color: "var(--text-secondary)",
                fontWeight: 600,
                padding: "8px 0",
                fontSize: 14,
              }}>
                <span>Sub Total</span>
                <span>₹{subTotal.toFixed(2)}</span>
              </div>
              <div style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                color: "var(--text-secondary)",
                fontWeight: 600,
                padding: "8px 0",
                fontSize: 14,
              }}>
                <span>Tax (Est.)</span>
                <span>₹{tax.toFixed(2)}</span>
              </div>
              {discountAmount > 0 && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "var(--success, #27ae60)", fontWeight: 600, padding: "8px 0", fontSize: 14 }}>
                  <span>Discount</span>
                  <span>-₹{discountAmount.toFixed(2)}</span>
                </div>
              )}
              <div style={{
                height: 1,
                background: "var(--component-border)",
                margin: "12px 0",
              }} />
              <div style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                fontWeight: 800,
                color: "var(--text-primary)",
                fontSize: 20,
              }}>
                <span>Total Payment</span>
                <span style={{ fontSize: 24, color: "var(--primary)" }}>₹{total.toFixed(2)}</span>
              </div>
            </div>

            <button
              disabled={!canContinueFromStep2 || creatingOrder || addingItems}
              onClick={handleProceedToSummary}
              style={{
                marginTop: 16,
                height: 52,
                borderRadius: 14,
                background: !canContinueFromStep2 || creatingOrder || addingItems
                  ? "var(--component-border)"
                  : "linear-gradient(135deg, var(--primary) 0%, var(--primary) 100%)",
                color: !canContinueFromStep2 || creatingOrder || addingItems ? "var(--text-tertiary)" : "white",
                fontWeight: 700,
                fontSize: 15,
                boxShadow: !canContinueFromStep2 || creatingOrder || addingItems
                  ? "none"
                  : "0 4px 14px rgba(139, 92, 246, 0.35)",
                border: "none",
                cursor: !canContinueFromStep2 || creatingOrder || addingItems ? "not-allowed" : "pointer",
                transition: "all 0.2s ease",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
              onMouseEnter={(e) => {
                if (canContinueFromStep2 && !creatingOrder && !addingItems) {
                  e.currentTarget.style.transform = "translateY(-2px)";
                  e.currentTarget.style.boxShadow = "0 6px 20px rgba(139, 92, 246, 0.45)";
                }
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = "translateY(0)";
                e.currentTarget.style.boxShadow = !canContinueFromStep2 || creatingOrder || addingItems
                  ? "none"
                  : "0 4px 14px rgba(139, 92, 246, 0.35)";
              }}
            >
              {creatingOrder || addingItems ? (
                <>
                  <Loader2 size={18} className="animate-spin" /> Processing...
                </>
              ) : (
                <>
                  {proceedLabel} {sendsKot && !justReview ? <Printer size={18} /> : <ArrowRight size={18} />}
                </>
              )}
            </button>
            {sendsKot && <div style={{ textAlign: "center" }}><KotPrinterSettings outletName={selectedOutlet?.name} /></div>}
          </div>

          {/* ---- Mobile Floating Cart FAB ---- */}
          {isMobile && step === 2 && (
            <button
              className={styles.floatingCartFab}
              onClick={() => setMobileCartOpen(true)}
              aria-label={`View cart with ${cart.length} items`}
            >
              <div className={styles.floatingCartFabLeft}>
                <ShoppingCart size={20} />
                <span>View Cart</span>
                {cart.length > 0 && (
                  <span className={styles.floatingCartFabBadge}>{cart.length}</span>
                )}
              </div>
              <span className={styles.floatingCartFabPrice}>₹{total.toFixed(2)}</span>
            </button>
          )}

          {/* ---- Mobile Cart Bottom Sheet ---- */}
          {isMobile && mobileCartOpen && step === 2 && (
            <>
              <div
                className={styles.mobileCartOverlay}
                onClick={() => setMobileCartOpen(false)}
                aria-hidden="true"
              />
              <div
                className={styles.mobileCartSheet}
                role="dialog"
                aria-modal="true"
                aria-label="Order cart"
              >
                <div className={styles.mobileCartSheetHandle} />
                <div className={styles.mobileCartSheetHeader}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 700, fontSize: 16 }}>
                    <ShoppingCart size={20} style={{ color: "var(--primary)" }} />
                    <span>Order Details</span>
                    {cart.length > 0 && (
                      <span style={{
                        background: "rgba(139, 92, 246, 0.12)",
                        color: "var(--primary)",
                        borderRadius: 12,
                        padding: "2px 10px",
                        fontSize: 13,
                        fontWeight: 800,
                      }}>{cart.length} items</span>
                    )}
                  </div>
                  <button
                    onClick={() => setMobileCartOpen(false)}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      background: "#111827",
                      color: "white",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      border: "none",
                      cursor: "pointer",
                    }}
                    aria-label="Close cart"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className={styles.mobileCartSheetBody}>
                  {cart.length === 0 && (!currentOrder || visibleItems.length === 0) ? (
                    <div style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "32px 20px",
                      textAlign: "center",
                      color: "var(--text-secondary)",
                    }}>
                      <div style={{
                        width: 56, height: 56, borderRadius: 14,
                        border: "1px solid var(--component-border)",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        marginBottom: 14, background: "var(--bg-surface)",
                      }}>
                        <ShoppingCart size={28} style={{ color: "var(--component-border-hover, #94a3b8)" }} />
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)", marginBottom: 6 }}>No items yet</div>
                      <div style={{ fontSize: 13 }}>Add items from the menu to get started</div>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {/* Existing order items */}
                      {currentOrder && visibleItems.length > 0 && (
                        <div style={{ marginBottom: 6 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-tertiary)", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Existing Items</div>
                          {visibleItems.map((item) => (
                            <div key={item.id} style={{
                              padding: 10, background: "var(--bg-surface)", borderRadius: 12,
                              border: "1px solid var(--component-border)",
                              display: "flex", justifyContent: "space-between", alignItems: "center",
                              marginBottom: 6,
                            }}>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>{item.itemName}</div>
                                <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>Qty: {Number(item.qty)}</div>
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontSize: 13, fontWeight: 800 }}>₹{Number(item.lineTotal).toFixed(2)}</span>
                                {item.status === "OPEN" && currentOrder && currentOrder.status !== "PAID" && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveExistingItem(item.id)}
                                    disabled={removingItemId === item.id}
                                    aria-label={`Remove ${item.itemName}`}
                                    style={{ width: 28, height: 28, borderRadius: 8, border: "1px solid var(--component-border)", background: "transparent", color: "var(--danger)", cursor: "pointer", lineHeight: 1 }}
                                  >
                                    ✕
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Cart items */}
                      {cart.map((line, idx) => (
                        <div
                          key={`${line.menuItem.id}-${idx}`}
                          style={{
                            borderRadius: 12, border: "1px solid var(--component-border)",
                            background: "var(--bg-surface)", padding: 12,
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", marginBottom: 10 }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: 14, fontWeight: 700 }}>{line.menuItem.name}</div>
                              {line.note && <div style={{ fontSize: 11, color: "var(--text-secondary)", fontStyle: "italic", marginTop: 2 }}>Note: {line.note}</div>}
                            </div>
                            <button
                              onClick={() => removeLine(idx)}
                              aria-label="Remove item"
                              style={{
                                width: 30, height: 30, borderRadius: 8,
                                background: "rgba(239,68,68,0.1)", color: "var(--danger)",
                                display: "flex", alignItems: "center", justifyContent: "center",
                                border: "none", cursor: "pointer", flexShrink: 0, marginLeft: 8,
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 10, borderTop: "1px solid var(--bg-tertiary, #f1f5f9)" }}>
                            <div style={{ fontSize: 15, fontWeight: 800, color: "var(--primary)" }}>₹{Number(line.menuItem.basePrice).toFixed(2)}</div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <button
                                onClick={() => updateLineQty(idx, -1)}
                                style={{
                                  width: 34, height: 34, borderRadius: 10,
                                  background: "var(--bg-tertiary, #f1f5f9)", display: "flex",
                                  alignItems: "center", justifyContent: "center",
                                  border: "none", cursor: "pointer",
                                }}
                                aria-label="Decrease quantity"
                              >
                                <Minus size={14} />
                              </button>
                              <span style={{ width: 30, textAlign: "center", fontSize: 15, fontWeight: 800 }}>{line.qty}</span>
                              <button
                                onClick={() => updateLineQty(idx, 1)}
                                style={{
                                  width: 34, height: 34, borderRadius: 10,
                                  background: "var(--bg-tertiary, #f1f5f9)", display: "flex",
                                  alignItems: "center", justifyContent: "center",
                                  border: "none", cursor: "pointer",
                                }}
                                aria-label="Increase quantity"
                              >
                                <Plus size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className={styles.mobileCartSheetFooter}>
                  {/* Summary */}
                  <div style={{
                    borderRadius: 14, border: "1px solid var(--component-border)",
                    background: "var(--bg-surface)", padding: 12, marginBottom: 12,
                  }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-secondary)", fontWeight: 600, marginBottom: 6 }}>
                      <span>Sub Total</span><span>₹{subTotal.toFixed(2)}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-secondary)", fontWeight: 600, marginBottom: 8 }}>
                      <span>Tax (Est.)</span><span>₹{tax.toFixed(2)}</span>
                    </div>
                    {discountAmount > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--success, #27ae60)", fontWeight: 600, marginBottom: 8 }}>
                        <span>Discount</span><span>-₹{discountAmount.toFixed(2)}</span>
                      </div>
                    )}
                    <div style={{ height: 1, background: "var(--component-border)", marginBottom: 8 }} />
                    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, fontSize: 18 }}>
                      <span>Total</span>
                      <span style={{ color: "var(--primary)", fontSize: 20 }}>₹{total.toFixed(2)}</span>
                    </div>
                  </div>

                  {/* Continue CTA */}
                  <button
                    disabled={!canContinueFromStep2 || creatingOrder || addingItems}
                    onClick={() => {
                      setMobileCartOpen(false);
                      handleProceedToSummary();
                    }}
                    style={{
                      width: "100%",
                      height: 52,
                      borderRadius: 14,
                      background: !canContinueFromStep2 || creatingOrder || addingItems
                        ? "var(--component-border)"
                        : "linear-gradient(135deg, var(--primary) 0%, #7c3aed 100%)",
                      color: !canContinueFromStep2 || creatingOrder || addingItems ? "var(--text-tertiary)" : "white",
                      fontWeight: 700,
                      fontSize: 15,
                      boxShadow: !canContinueFromStep2 || creatingOrder || addingItems
                        ? "none"
                        : "0 4px 14px rgba(139, 92, 246, 0.35)",
                      border: "none",
                      cursor: !canContinueFromStep2 || creatingOrder || addingItems ? "not-allowed" : "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                    }}
                  >
                    {creatingOrder || addingItems ? (
                      <><Loader2 size={18} className="animate-spin" /> Processing...</>
                    ) : (
                      <>{proceedLabel} {sendsKot && !justReview ? <Printer size={18} /> : <ArrowRight size={18} />}</>
                    )}
                  </button>
                  {sendsKot && <div style={{ textAlign: "center" }}><KotPrinterSettings outletName={selectedOutlet?.name} /></div>}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Step 3: Review */}
      {step === 3 && currentOrder && (() => {
        const editable = currentOrder.status !== "BILLED" && currentOrder.status !== "PAID";
        const hasDiscount = Number(currentOrder.discountTotal) > 0;
        const fieldStyle: React.CSSProperties = { padding: "10px", borderRadius: 10, border: "1px solid var(--component-border)", background: "var(--component-bg)", color: "var(--text-primary)", fontSize: 13 };
        const orderTable = tables.find((t) => t.id === currentOrder.tableId)?.tableCode;
        const typeLabel = currentOrder.orderType === "DINE_IN" ? "Dine in" : currentOrder.orderType === "TAKEAWAY" ? "Takeaway" : "Delivery";
        const itemCount = visibleItems.reduce((n, i) => n + Number(i.qty), 0);
        const chip: React.CSSProperties = { display: "inline-flex", alignItems: "center", padding: "5px 12px", borderRadius: 999, fontSize: 12, fontWeight: 700, background: "var(--bg-tertiary)", color: "var(--text-secondary)" };
        const moneyRow = (label: string, value: number, tone?: string) => (
          <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", fontSize: 14, fontWeight: 600, color: tone ?? "var(--text-secondary)" }}>
            <span>{label}</span><span>{tone ? "−" : ""}₹{value.toFixed(2)}</span>
          </div>
        );
        return (
          <div className={styles.reviewGrid}>
            <section className={styles.reviewCard}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", paddingBottom: 14, marginBottom: 6, borderBottom: "1px solid var(--bg-tertiary)" }}>
                <div style={{ fontSize: 17, fontWeight: 800, color: "var(--text-primary)" }}>
                  Order #{currentOrder.id.slice(-4).toUpperCase()}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ ...chip, background: "rgba(139, 92, 246, 0.12)", color: "var(--primary)" }}>{typeLabel}</span>
                  {orderTable && <span style={chip}>Table {orderTable}</span>}
                  <span style={chip}>{itemCount} item{itemCount === 1 ? "" : "s"}</span>
                </div>
              </div>
              <div role="list">
                {visibleItems.map((item) => (
                  <div key={item.id} role="listitem" style={{ display: "grid", gridTemplateColumns: "36px 1fr auto", gap: 12, alignItems: "center", padding: "12px 0", borderBottom: "1px solid var(--bg-tertiary)" }}>
                    <span style={{ height: 30, borderRadius: 8, background: "var(--bg-tertiary)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 800, color: "var(--text-primary)" }}>{Number(item.qty)}×</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>{item.itemName}</div>
                      <div style={{ fontSize: 12, color: "var(--text-tertiary)", fontWeight: 600 }}>₹{Number(item.unitPrice).toFixed(2)} each</div>
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: "var(--text-primary)" }}>₹{Number(item.lineTotal).toFixed(2)}</div>
                  </div>
                ))}
              </div>
              {editable && (
                <button type="button" onClick={() => setStep(2)} style={{ marginTop: 14, display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", borderRadius: 10, border: "1px dashed var(--component-border-hover, var(--component-border))", background: "transparent", color: "var(--primary)", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
                  <Plus size={14} /> Add more items
                </button>
              )}
            </section>

            <aside className={styles.reviewCard} style={{ alignSelf: "start", position: isMobile ? "static" : "sticky", top: 16 }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 8, color: "var(--text-primary)" }}>Bill</div>
              {moneyRow("Subtotal", Number(currentOrder.subtotal))}
              {moneyRow("Tax", Number(currentOrder.taxTotal))}
              {hasDiscount && moneyRow("Discount", Number(currentOrder.discountTotal), "var(--success)")}

              {editable && (
                <div style={{ margin: "6px 0 4px" }}>
                  {!showDiscount && !hasDiscount ? (
                    <button type="button" onClick={() => setShowDiscount(true)} style={{ padding: 0, border: "none", background: "transparent", color: "var(--primary)", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>+ Add discount</button>
                  ) : (
                    <div style={{ padding: 12, borderRadius: 12, border: "1px dashed var(--component-border)" }}>
                      <div style={{ display: "grid", gridTemplateColumns: "104px 1fr", gap: 8, marginBottom: 8 }}>
                        <select value={discType} onChange={(e) => setDiscType(e.target.value as "FLAT" | "PERCENT")} style={fieldStyle}>
                          <option value="PERCENT">Percent %</option>
                          <option value="FLAT">Flat ₹</option>
                        </select>
                        <input type="number" min="0" step="0.01" placeholder={discType === "PERCENT" ? "e.g. 10" : "e.g. 50"} value={discValue} onChange={(e) => setDiscValue(e.target.value)} style={fieldStyle} />
                      </div>
                      <input placeholder="Reason (required), e.g. loyalty" value={discReason} onChange={(e) => setDiscReason(e.target.value)} style={{ ...fieldStyle, width: "100%", boxSizing: "border-box", marginBottom: 8 }} />
                      <div style={{ display: "flex", gap: 8 }}>
                        <button onClick={() => handleApplyDiscount(false)} disabled={discBusy} style={{ padding: "8px 14px", borderRadius: 10, border: 0, background: "var(--primary)", color: "white", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>{discBusy ? "Applying…" : "Apply"}</button>
                        {hasDiscount ? (
                          <button onClick={() => handleApplyDiscount(true)} disabled={discBusy} style={{ padding: "8px 14px", borderRadius: 10, border: "1px solid var(--component-border)", background: "transparent", color: "var(--text-primary)", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Remove</button>
                        ) : (
                          <button onClick={() => { setShowDiscount(false); setDiscError(null); }} style={{ padding: "8px 14px", borderRadius: 10, border: "1px solid var(--component-border)", background: "transparent", color: "var(--text-secondary)", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
                        )}
                      </div>
                      {discError && <div role="alert" style={{ marginTop: 8, fontSize: 12, color: "var(--danger, #c0392b)" }}>{discError}</div>}
                    </div>
                  )}
                </div>
              )}

              <div style={{ height: 1, background: "var(--component-border)", margin: "12px 0" }} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontWeight: 800, color: "var(--text-primary)" }}>
                <span style={{ fontSize: 16 }}>Total</span>
                <span style={{ fontSize: 28, color: "var(--primary)" }}>₹{Number(currentOrder.grandTotal).toFixed(2)}</span>
              </div>

              <button
                disabled={billingOrder}
                onClick={handleReviewPrimary}
                style={{ marginTop: 16, width: "100%", height: 54, borderRadius: 14, border: "none", background: billingOrder ? "var(--component-border)" : "var(--primary)", color: billingOrder ? "var(--text-tertiary)" : "white", fontWeight: 800, fontSize: 16, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 10, boxShadow: billingOrder ? "none" : "0 4px 14px rgba(139, 92, 246, 0.35)", cursor: billingOrder ? "not-allowed" : "pointer" }}
              >
                {billingOrder ? (<><Loader2 size={18} className="animate-spin" /> Processing...</>) : reviewNeedsKot ? (<>Print KOT <Printer size={18} /></>) : kotEnabled ? (<>Bill &amp; Print <Printer size={18} /></>) : (<>Proceed to Payment <ArrowRight size={18} /></>)}
              </button>
              {kotButtons}
            </aside>
          </div>
        );
      })()}

      {/* Step 4: Payment */}
      {step === 4 && currentOrder && (
        <div style={{ marginTop: isMobile ? 12 : 20 }}>
          {showPaymentIframe && paymentLink ? (
            // Payment iframe view
            <div style={{
              width: "min(800px, 95vw)",
              margin: "0 auto",
              height: "600px",
              display: "flex",
              flexDirection: "column",
              background: "var(--bg-surface)",
              borderRadius: 24,
              boxShadow: "var(--shadow-md)",
              border: "1px solid var(--border-light)",
              overflow: "hidden",
            }}>
              <div style={{
                borderBottom: "1px solid var(--bg-tertiary)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                background: "linear-gradient(135deg, var(--bg-secondary) 0%, var(--bg-tertiary) 100%)",
              }}>
                <div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: "var(--text-primary)" }}>Complete Payment</div>
                  <div style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 4 }}>
                    Amount: <strong style={{ color: "var(--text-primary)" }}>₹{Number(currentOrder.grandTotal).toFixed(2)}</strong>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  {paymentStatus && (
                    <div style={{
                      padding: "10px 16px",
                      borderRadius: 12,
                      background: paymentStatus.transactionStatus === "CAPTURED" ? "rgba(16, 185, 129, 0.1)" :
                                 paymentStatus.transactionStatus === "FAILED" ? "rgba(239, 68, 68, 0.1)" : "rgba(245, 158, 11, 0.1)",
                      color: paymentStatus.transactionStatus === "CAPTURED" ? "var(--success)" :
                             paymentStatus.transactionStatus === "FAILED" ? "var(--danger)" : "var(--warning)",
                      fontSize: 13,
                      fontWeight: 700,
                      border: `1px solid ${paymentStatus.transactionStatus === "CAPTURED" ? "rgba(16, 185, 129, 0.2)" :
                               paymentStatus.transactionStatus === "FAILED" ? "rgba(239, 68, 68, 0.2)" : "rgba(245, 158, 11, 0.2)"}`,
                    }}>
                      {paymentStatus.transactionStatus === "CAPTURED" ? "✓ Payment Successful" :
                       paymentStatus.transactionStatus === "FAILED" ? "✗ Payment Failed" :
                       paymentStatus.transactionStatus === "PENDING" ? "⏳ Processing..." :
                       "Checking status..."}
                    </div>
                  )}
                  <button
                    onClick={() => {
                      stopPaymentStatusPolling();
                      setShowPaymentIframe(false);
                      setPaymentLink(null);
                      setProcessingPayment(false);
                    }}
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      background: "#111827",
                      color: "white",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      border: "none",
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "#374151";
                      e.currentTarget.style.transform = "scale(1.05)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "#111827";
                      e.currentTarget.style.transform = "scale(1)";
                    }}
                    title="Close"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>
              <div style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: "40px",
                textAlign: "center",
              }}>
                <div style={{ marginBottom: 24, fontSize: 16, color: "var(--text-secondary)" }}>
                  Payment page has been opened in a new tab.<br/>
                  Please complete the payment there.
                </div>
                <button
                  onClick={() => window.open(paymentLink, '_blank')}
                  style={{
                    padding: "12px 24px",
                    borderRadius: 14,
                    background: "linear-gradient(135deg, var(--primary) 0%, var(--primary) 100%)",
                    color: "white",
                    fontSize: 14,
                    fontWeight: 700,
                    border: "none",
                    cursor: "pointer",
                    boxShadow: "0 4px 14px rgba(139, 92, 246, 0.35)",
                    transition: "all 0.2s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = "translateY(-2px)";
                    e.currentTarget.style.boxShadow = "0 6px 20px rgba(139, 92, 246, 0.45)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = "translateY(0)";
                    e.currentTarget.style.boxShadow = "0 4px 14px rgba(139, 92, 246, 0.35)";
                  }}
                >
                  Click to open again
                </button>
              </div>
            </div>
          ) : (
            // Payment method selection view
            (() => {
              const grand = Number(currentOrder.grandTotal);
              const roundUps = Array.from(new Set([50, 100, 500, 1000].map((n) => Math.ceil(grand / n) * n))).filter((v) => v > grand).slice(0, 3);
              const tendered = cashTendered.trim() === "" ? null : Number(cashTendered);
              const shortBy = selectedPaymentMethod === "CASH" && tendered !== null && Number.isFinite(tendered) && tendered < grand;
              const change = tendered !== null && Number.isFinite(tendered) && tendered >= grand ? tendered - grand : null;
              const itemCount = visibleItems.reduce((n, i) => n + Number(i.qty), 0);
              const typeLabel = currentOrder.orderType === "DINE_IN" ? "Dine in" : currentOrder.orderType === "TAKEAWAY" ? "Takeaway" : "Delivery";
              const chipBtn: React.CSSProperties = { padding: "9px 16px", borderRadius: 10, border: "1px solid var(--component-border)", background: "var(--bg-surface)", color: "var(--text-primary)", fontWeight: 700, fontSize: 14, cursor: "pointer" };
              return (
                <div className={styles.reviewGrid} style={{ marginTop: 0 }}>
                  <section className={styles.reviewCard}>
                    <div style={{ fontSize: 17, fontWeight: 800, color: "var(--text-primary)", marginBottom: 14 }}>Payment method</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: isMobile ? 10 : 14 }}>
                      {[
                        { value: "CASH", label: "Cash", icon: Banknote, color: "var(--success)" },
                        { value: "CARD", label: "Card", icon: CreditCard, color: "var(--info)" },
                        { value: "UPI", label: "UPI", icon: Smartphone, color: "var(--primary)" },
                        { value: "GATEWAY", label: "Online", icon: Wallet, color: "var(--warning)" },
                      ].map((method) => {
                        const Icon = method.icon;
                        const on = selectedPaymentMethod === method.value;
                        return (
                          <button
                            key={method.value}
                            onClick={() => setSelectedPaymentMethod(method.value as PaymentMethod)}
                            disabled={processingPayment}
                            aria-pressed={on}
                            style={{ borderRadius: 14, border: `2px solid ${on ? method.color : "var(--component-border)"}`, background: on ? `${method.color}15` : "var(--bg-surface)", padding: isMobile ? "14px 10px" : "20px 16px", display: "flex", alignItems: "center", gap: 12, fontWeight: 700, color: on ? method.color : "var(--text-secondary)", fontSize: 15, cursor: processingPayment ? "not-allowed" : "pointer" }}
                          >
                            <Icon size={26} /> <span>{method.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {selectedPaymentMethod === "CASH" && (
                      <div style={{ marginTop: 20, padding: 16, borderRadius: 14, background: "var(--component-bg)", border: "1px solid var(--component-border)" }}>
                        <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--text-secondary)", marginBottom: 8 }}>Cash received (optional)</label>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            value={cashTendered}
                            onChange={(e) => setCashTendered(e.target.value)}
                            placeholder="₹ amount"
                            style={{ width: 140, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--component-border)", background: "var(--bg-surface)", color: "var(--text-primary)", fontSize: 16, fontWeight: 700 }}
                          />
                          <button type="button" style={chipBtn} onClick={() => setCashTendered(String(grand))}>Exact</button>
                          {roundUps.map((v) => (
                            <button key={v} type="button" style={chipBtn} onClick={() => setCashTendered(String(v))}>₹{v}</button>
                          ))}
                        </div>
                        {change !== null && (
                          <div style={{ marginTop: 12, fontSize: 15, fontWeight: 800, color: "var(--success)" }}>Change to return: ₹{change.toFixed(2)}</div>
                        )}
                        {shortBy && (
                          <div role="alert" style={{ marginTop: 12, fontSize: 13, fontWeight: 700, color: "var(--danger)" }}>₹{(grand - (tendered as number)).toFixed(2)} short of the total</div>
                        )}
                      </div>
                    )}
                  </section>

                  <aside className={styles.reviewCard} style={{ alignSelf: "start", position: isMobile ? "static" : "sticky", top: 16 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13, fontWeight: 700, color: "var(--text-secondary)" }}>
                      <span>Order #{currentOrder.id.slice(-4).toUpperCase()} · {typeLabel}</span>
                      <button type="button" onClick={() => setStep(3)} disabled={processingPayment} style={{ padding: 0, border: "none", background: "transparent", color: "var(--primary)", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>View bill</button>
                    </div>
                    <div style={{ marginTop: 14, fontSize: 12, fontWeight: 600, color: "var(--text-tertiary)" }}>Amount due · {itemCount} item{itemCount === 1 ? "" : "s"}</div>
                    <div style={{ fontSize: 40, fontWeight: 800, color: "var(--primary)", lineHeight: 1.1 }}>₹{grand.toFixed(2)}</div>
                    <button
                      disabled={processingPayment || shortBy}
                      onClick={handleProcessPayment}
                      style={{ marginTop: 18, width: "100%", height: 56, borderRadius: 14, border: "none", background: processingPayment || shortBy ? "var(--component-border)" : "var(--success)", color: processingPayment || shortBy ? "var(--text-tertiary)" : "white", fontWeight: 800, fontSize: 16, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 10, cursor: processingPayment || shortBy ? "not-allowed" : "pointer" }}
                    >
                      {processingPayment ? (<><Loader2 size={18} className="animate-spin" /> Processing Payment...</>) : (<>{selectedPaymentMethod === "GATEWAY" ? "Continue to online payment" : `Collect ₹${grand.toFixed(2)}`} <Check size={18} /></>)}
                    </button>
                    {kotButtons}
                  </aside>
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* Add Item Modal */}
      {openAddModalFor && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.6)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 3000,
            padding: 20,
            animation: "fadeIn 0.2s ease",
          }}
          onMouseDown={() => setOpenAddModalFor(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            style={{
              width: "min(520px, 96vw)",
              maxHeight: "86vh",
              background: "var(--bg-surface)",
              borderRadius: 24,
              border: "1px solid var(--border-light)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              animation: "slideUp 0.3s ease",
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div style={{
              padding: "20px 24px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "1px solid var(--bg-tertiary)",
              background: "var(--primary-light)",
            }}>
              <div style={{ fontWeight: 800, fontSize: 18, display: "inline-flex", gap: 10, alignItems: "center" }}>
                <span style={{ fontSize: 24 }}>🛒</span> Add to Cart
              </div>
              <button
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 12,
                  background: "#111827",
                  color: "white",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "none",
                  cursor: "pointer",
                  transition: "all 0.2s ease",
                }}
                onClick={() => setOpenAddModalFor(null)}
                aria-label="Close"
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = "#374151";
                  e.currentTarget.style.transform = "scale(1.05)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "#111827";
                  e.currentTarget.style.transform = "scale(1)";
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{
              display: "grid",
              gridTemplateColumns: "100px 1fr auto",
              gap: 16,
              padding: "20px 24px",
            }}>
              {openAddModalFor.images && openAddModalFor.images.length > 0 ? (
                <Image
                  src={getImageUrl(openAddModalFor.images[0].imageUrl) || ""}
                  alt={openAddModalFor.name}
                  width={100}
                  height={100}
                  style={{ objectFit: "cover", borderRadius: 14, border: "1px solid var(--component-border)" }}
                />
              ) : (
                <div style={{
                  width: 100,
                  height: 100,
                  borderRadius: 14,
                  background: "var(--bg-tertiary)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "var(--text-tertiary)",
                  fontSize: 11,
                  fontWeight: 600,
                  border: "1px solid var(--component-border)",
                }}>
                  No Image
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 6, color: "var(--text-primary)" }}>{openAddModalFor.name}</div>
                <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{openAddModalFor.description || "No description"}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 4, fontWeight: 600 }}>Base Price</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: "var(--primary)" }}>₹{Number(openAddModalFor.basePrice).toFixed(2)}</div>
              </div>
            </div>

            <div style={{ padding: "0 24px 20px" }}>
              <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12, color: "var(--text-secondary)" }}>Special Instructions (Optional)</div>
              <textarea
                placeholder="Add any special instructions..."
                value={addModalNote}
                onChange={(e) => setAddModalNote(e.target.value)}
                rows={3}
                style={{
                  width: "100%",
                  borderRadius: 12,
                  border: "1px solid var(--component-border)",
                  padding: "12px 16px",
                  outline: "none",
                  background: "var(--component-bg)",
                  fontSize: 14,
                  fontFamily: "inherit",
                  resize: "vertical",
                  boxSizing: "border-box",
                  transition: "all 0.2s ease",
                }}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = "var(--primary)";
                  e.currentTarget.style.background = "var(--bg-surface)";
                  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(139, 92, 246, 0.1)";
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = "var(--component-border)";
                  e.currentTarget.style.background = "var(--bg-secondary)";
                  e.currentTarget.style.boxShadow = "none";
                }}
              />
            </div>

            <div style={{
              padding: "20px 24px",
              borderTop: "1px solid var(--bg-tertiary)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
            }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
                <button
                  onClick={() => setAddModalQty((q) => Math.max(1, q - 1))}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: "var(--bg-tertiary)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "none",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "var(--component-border)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "var(--bg-tertiary)";
                  }}
                >
                  <Minus size={18} style={{ color: "var(--text-secondary)" }} />
                </button>
                <div style={{
                  width: 50,
                  textAlign: "center",
                  fontSize: 18,
                  fontWeight: 800,
                  color: "var(--text-primary)",
                }}>
                  {addModalQty}
                </div>
                <button
                  onClick={() => setAddModalQty((q) => q + 1)}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: "var(--bg-tertiary)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "none",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "var(--component-border)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "var(--bg-tertiary)";
                  }}
                >
                  <Plus size={18} style={{ color: "var(--text-secondary)" }} />
                </button>
              </div>

              <button
                onClick={confirmAddFromModal}
                style={{
                  height: 44,
                  padding: "0 24px",
                  borderRadius: 12,
                  background: "linear-gradient(135deg, var(--primary) 0%, var(--primary) 100%)",
                  color: "white",
                  fontWeight: 700,
                  fontSize: 14,
                  boxShadow: "0 4px 14px rgba(139, 92, 246, 0.35)",
                  border: "none",
                  cursor: "pointer",
                  transition: "all 0.2s ease",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = "translateY(-1px)";
                  e.currentTarget.style.boxShadow = "0 6px 20px rgba(139, 92, 246, 0.45)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "0 4px 14px rgba(139, 92, 246, 0.35)";
                }}
              >
                Add to Cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Styles */}
      <style jsx global>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes slideUp {
          from { transform: translateY(20px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
