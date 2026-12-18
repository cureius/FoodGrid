package com.foodgrid.pos.service;

import com.foodgrid.auth.model.Outlet;
import com.foodgrid.auth.model.ShiftSession;
import com.foodgrid.auth.repo.OutletRepository;
import com.foodgrid.auth.repo.ShiftSessionRepository;
import com.foodgrid.common.audit.AuditLogService;
import com.foodgrid.common.exception.*;
import com.foodgrid.common.idempotency.IdempotencyService;
import com.foodgrid.common.idempotency.RequestHash;
import com.foodgrid.common.logging.AppLogger;
import com.foodgrid.common.security.TenantGuards;
import com.foodgrid.common.util.Ids;
import com.foodgrid.integration.service.IntegrationService;
import com.foodgrid.pos.dto.*;
import com.foodgrid.pos.model.*;
import com.foodgrid.pos.repo.*;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import org.eclipse.microprofile.jwt.JsonWebToken;
import org.jboss.logging.Logger;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.List;

@ApplicationScoped
public class OrderPosService {

  private static final Logger LOG = Logger.getLogger(OrderPosService.class);
  private static final String OP_PAY = "POS_ORDER_PAY";

  @Inject ShiftSessionRepository sessionRepository;
  @Inject OrderRepository orderRepository;
  @Inject OrderItemRepository orderItemRepository;
  @Inject MenuItemRepository menuItemRepository;
  @Inject MenuItemImageRepository menuItemImageRepository;
  @Inject MenuItemRecipeRepository recipeRepository;
  @Inject PaymentRepository paymentRepository;
  @Inject DiningTableRepository tableRepository;
  @Inject IngredientService ingredientService;
  @Inject OrderTypePricingService orderTypePricing;
  @Inject SecurityIdentity identity;
  @Inject TenantGuards guards;
  @Inject IdempotencyService idempotency;
  @Inject AuditLogService audit;
  @Inject JsonWebToken jwt;
  @Inject OutletRepository outletRepository;
  @Inject IntegrationService integrationService;
  @Inject AppLogger appLogger;

  @Transactional
  public OrderResponse create(final OrderCreateRequest req, final String outletIdParam) {
    final String outletId = (outletIdParam != null && !outletIdParam.isBlank()) ? outletIdParam : claimRequired("outletId");
    guards.requireOutletInTenant(outletId);

    // Check if this is admin access (no sessionId in token) or POS access
    final boolean isAdminAccess = claim("sessionId") == null;
    final ShiftSession ss = isAdminAccess ? null : activeSession();

    // Offline-capable clients send their own order id; replaying the same create returns the existing order.
    final String clientId = validClientId(req.id());
    if (clientId != null) {
      final Order existing = orderRepository.findByIdOptional(clientId).orElse(null);
      if (existing != null) {
        if (!guards.requireTenant().equals(existing.tenantId)) {
          throw ValidationException.invalidInput("Order id is already in use");
        }
        return get(existing.id);
      }
    }

    final Order o = new Order();
    o.id = clientId != null ? clientId : Ids.uuid();
    o.outletId = outletId;
    o.tenantId = guards.requireTenant();
    o.deviceId = isAdminAccess ? "admin-device" : ss.deviceId;
    o.shiftId = isAdminAccess ? "admin-shift" : ss.shiftId;
    o.employeeId = isAdminAccess ? "admin" : employeeId();
    o.customerId = null; // POS orders don't have customerId
    o.tableId = (req.tableId() == null || req.tableId().isBlank()) ? null : req.tableId();
    if (o.tableId != null) {
      final DiningTable table = tableRepository.findByIdAndOutlet(o.tableId, outletId)
        .orElseThrow(() -> ValidationException.invalidInput("Table does not belong to this outlet"));
      if (table.status != DiningTable.Status.ACTIVE) {
        throw ValidationException.invalidInput("Table is not active");
      }
      final boolean busy = orderRepository.list("outletId = ?1 and tableId = ?2", outletId, o.tableId)
        .stream().anyMatch(x -> isActiveStatus(x.status));
      if (busy) {
        throw ValidationException.invalidInput("Table already has a running order");
      }
    }
    o.orderType = parseOrderType(req.orderType());
    o.status = Order.Status.OPEN;
    o.subtotal = moneyZero();
    o.taxTotal = moneyZero();
    o.discountTotal = moneyZero();
    o.grandTotal = moneyZero();
    o.notes = req.notes();
    o.createdAt = trustedClientTime(req.clientCreatedAt());
    o.updatedAt = Instant.now();

    orderRepository.persist(o);

    return toResponse(o, List.of());
  }

  @Transactional
  public OrderResponse addItem(final String orderId, final OrderAddItemRequest req) {
    appLogger.info(LOG, "Adding item %s to order %s, qty=%s", req.itemId(), orderId, req.qty());
    final Order o = getOrderForOutlet(orderId);

    // Replay of an add-item the server already applied (offline client retrying after a lost response).
    final String clientItemId = validClientId(req.id());
    if (clientItemId != null) {
      final OrderItem existing = orderItemRepository.findByIdOptional(clientItemId).orElse(null);
      if (existing != null) {
        if (!existing.orderId.equals(o.id)) {
          throw ValidationException.invalidInput("Order item id is already in use");
        }
        return get(orderId);
      }
    }

    ensureCanEdit(o);

    if (req.qty().compareTo(BigDecimal.ZERO) <= 0) {
      throw ValidationException.invalidQuantity();
    }

    final MenuItem mi = menuItemRepository.findByIdAndOutlet(req.itemId(), o.outletId)
      .orElseThrow(() -> ResourceNotFoundException.menuItem(req.itemId()));

    if (mi.status != MenuItem.Status.ACTIVE) {
      throw BusinessException.menuItemInactive(req.itemId());
    }

    if (!orderTypePricing.isAvailable(mi, o.orderType)) {
      throw ValidationException.invalidInput(mi.name + " is not available for " + o.orderType.name());
    }
    final BigDecimal unitPrice = orderTypePricing.priceFor(mi, o.orderType);

    final OrderItem oi = new OrderItem();
    oi.id = clientItemId != null ? clientItemId : Ids.uuid();
    oi.orderId = o.id;
    oi.itemId = mi.id;
    oi.itemName = mi.name;
    oi.qty = req.qty();
    oi.unitPrice = unitPrice;
    oi.lineTotal = money(req.qty().multiply(unitPrice));
    oi.status = OrderItem.Status.OPEN;
    oi.createdAt = Instant.now();

    orderItemRepository.persist(oi);

    clearDiscountOnItemChange(o);
    recomputeTotals(o);

    return get(orderId);
  }

  @Transactional
  public OrderResponse cancelItem(final String orderId, final String orderItemId) {
    appLogger.info(LOG, "Cancelling item %s from order %s", orderItemId, orderId);
    final Order o = getOrderForOutlet(orderId);
    ensureCanEdit(o);

    final OrderItem oi = orderItemRepository.findByIdAndOrder(orderItemId, o.id)
      .orElseThrow(() -> ResourceNotFoundException.generic("OrderItem", orderItemId));

    if (oi.status != OrderItem.Status.OPEN) {
      throw BusinessException.orderNotEditable(orderId, "Item is in " + oi.status + " state");
    }

    oi.status = OrderItem.Status.CANCELLED;
    orderItemRepository.persist(oi);

    clearDiscountOnItemChange(o);
    recomputeTotals(o);

    return get(orderId);
  }

  @Transactional
  public OrderResponse markServed(final String orderId) {
    appLogger.info(LOG, "Marking order %s as served", orderId);
    final Order o = getOrderForOutlet(orderId);

    // Business Logic:
    // TAKEAWAY: PAID -> KOT_SENT -> SERVED
    // DINE_IN: KOT_SENT -> SERVED
    if (o.status != Order.Status.KOT_SENT) {
      throw BusinessException.invalidOrderTransition(o.status.name(), "SERVED", "Order must be in KOT_SENT state first");
    }

    // Deduct ingredients from stock for all order items
    deductIngredientsFromStock(o);

    o.status = Order.Status.SERVED;
    o.updatedAt = Instant.now();
    orderRepository.persist(o);

    integrationService.updateExternalStatus(o, Order.Status.SERVED);

    audit.record("ORDER_SERVED", o.outletId, "Order", o.id, "Order marked as served");

    return get(orderId);
  }

  @Transactional
  public OrderResponse updateItemStatus(final String orderId, final String itemId, final String statusVal) {
    appLogger.info(LOG, "Updating item %s status to %s for order %s", itemId, statusVal, orderId);
    final Order o = getOrderForOutlet(orderId);
    final OrderItem oi = orderItemRepository.findByIdAndOrder(itemId, o.id)
      .orElseThrow(() -> ResourceNotFoundException.generic("OrderItem", itemId));

    try {
      final OrderItem.Status newStatus = OrderItem.Status.valueOf(statusVal.toUpperCase());

      if (newStatus == OrderItem.Status.SERVED && oi.status != OrderItem.Status.SERVED) {
        deductItemIngredients(o.outletId, o.id, oi);
      }

      oi.status = newStatus;
      orderItemRepository.persist(oi);

      // Auto-update order status if all items are served
      updateOrderStatusFromItems(o);

      return get(orderId);
    } catch (final IllegalArgumentException e) {
      throw ValidationException.invalidStatus(statusVal, "OPEN, PREPARING, SERVED, CANCELLED");
    }
  }

  private void updateOrderStatusFromItems(final Order o) {
    final List<OrderItem> items = orderItemRepository.listByOrder(o.id);
    final boolean allServedOrCancelled = items.stream()
      .allMatch(i -> i.status == OrderItem.Status.SERVED || i.status == OrderItem.Status.CANCELLED);
    
    if (allServedOrCancelled && !items.isEmpty()) {
       if (o.status == Order.Status.OPEN || o.status == Order.Status.KOT_SENT) {
           o.status = Order.Status.SERVED;
           o.updatedAt = Instant.now();
           orderRepository.persist(o);
           integrationService.updateExternalStatus(o, Order.Status.SERVED);
       }
    }
  }

  /** Dine-in always goes through the kitchen first; so does every order type at an outlet with KOT enabled. */
  private boolean usesKitchenFlow(final Order o) {
    if (o.orderType == Order.OrderType.DINE_IN) return true;
    return outletRepository.findByIdOptional(o.outletId).map(x -> x.kotEnabled).orElse(false);
  }

  private void deductIngredientsFromStock(final Order order) {
    final List<OrderItem> orderItems = orderItemRepository.listByOrder(order.id);
    for (final OrderItem orderItem : orderItems) {
      if (orderItem.status == OrderItem.Status.OPEN) {
        deductItemIngredients(order.outletId, order.id, orderItem);
        // Mark as served so a later per-item or whole-order serve cannot deduct the same stock again.
        orderItem.status = OrderItem.Status.SERVED;
        orderItemRepository.persist(orderItem);
      }
    }
  }

  private void deductItemIngredients(final String outletId, final String orderId, final OrderItem orderItem) {
    // Get recipe for this menu item
    final List<MenuItemRecipe> recipes = recipeRepository.findByMenuItemId(orderItem.itemId);
    
    for (final MenuItemRecipe recipe : recipes) {
      // Skip optional ingredients
      if (Boolean.TRUE.equals(recipe.isOptional)) {
        continue;
      }

      // Calculate total quantity needed (recipe quantity * order item quantity)
      final BigDecimal totalQuantity = recipe.quantity.multiply(orderItem.qty);
      
      // Get ingredient to check if it tracks inventory
      final Ingredient ingredient = Ingredient.findById(recipe.ingredientId);
      if (ingredient == null || !Boolean.TRUE.equals(ingredient.trackInventory)) {
        continue; // Skip ingredients that don't track inventory
      }

      // Create stock movement for usage
      try {
        final StockMovementCreateRequest stockMovementRequest = new StockMovementCreateRequest(
          recipe.ingredientId,
          com.foodgrid.pos.model.StockMovement.MovementType.USAGE,
          totalQuantity,
          recipe.unitId,
          null, // unitCost
          null, // supplierId
          null, // purchaseOrderNumber
          null, // invoiceNumber
          null, // wastageReason
          "Order #" + orderId + " - " + orderItem.itemName // notes
        );
        
        ingredientService.recordStockMovement(outletId, stockMovementRequest);
      } catch (final Exception e) {
        // Log error but continue with other ingredients
        audit.record("STOCK_DEDUCTION_FAILED", outletId, "Order", orderId, 
          "Failed to deduct ingredient " + recipe.ingredientId + ": " + e.getMessage());
      }
    }
  }
  @Transactional
  public OrderResponse bill(final String orderId) {
    appLogger.info(LOG, "Billing order %s", orderId);
    final Order o = getOrderForOutlet(orderId);

    // Kitchen flow (dine-in, or any order at an outlet with KOT enabled): OPEN / KOT_SENT / SERVED -> BILLED
    // Counter flow (takeaway/delivery at an outlet without KOT): OPEN -> BILLED
    if (!usesKitchenFlow(o)) {
      if (o.status != Order.Status.OPEN) {
        throw BusinessException.invalidOrderTransition(o.status.name(), "BILLED", "Takeaway order can only be billed from OPEN state");
      }
    } else if (o.status != Order.Status.OPEN && o.status != Order.Status.KOT_SENT && o.status != Order.Status.SERVED) {
      throw BusinessException.invalidOrderTransition(o.status.name(), "BILLED", "Order must be OPEN, KOT_SENT or SERVED before billing");
    }

    // Billed straight from OPEN/KOT_SENT never passes through SERVED, so deduct stock here.
    if (usesKitchenFlow(o) && o.status != Order.Status.SERVED) {
      deductIngredientsFromStock(o);
    }

    recomputeTotals(o);
    o.status = Order.Status.BILLED;
    o.updatedAt = Instant.now();
    orderRepository.persist(o);

    integrationService.updateExternalStatus(o, Order.Status.BILLED);

    return get(orderId);
  }

  @Transactional
  public OrderResponse updateStatus(final String orderId, String statusVal) {
    if (statusVal == null || statusVal.isBlank()) {
      throw ValidationException.missingField("status");
    }

    final Order o = getOrderForOutlet(orderId);
    statusVal = statusVal.trim().toUpperCase();

    final Order.Status newStatus;
    try {
      newStatus = Order.Status.valueOf(statusVal);
    } catch (final IllegalArgumentException e) {
      throw ValidationException.invalidStatus(statusVal, "KOT_SENT, SERVED, CANCELLED");
    }

    // Only kitchen/cancel transitions go through this endpoint. Billing and payment have their own
    // endpoints (bill, payments), so BILLED / PAID / OPEN can never be set directly.
    switch (newStatus) {
      case KOT_SENT -> {
        // Kitchen flow (dine-in, or KOT-enabled outlet): OPEN -> KOT_SENT.
        // Counter takeaway/delivery: PAID -> KOT_SENT. (Takeaway already PAID before KOT was enabled keeps working.)
        final boolean fromOpen = usesKitchenFlow(o) && o.status == Order.Status.OPEN;
        final boolean fromPaid = o.orderType != Order.OrderType.DINE_IN && o.status == Order.Status.PAID;
        if (!fromOpen && !fromPaid) {
          throw BusinessException.invalidOrderTransition(o.status.name(), "KOT_SENT",
            usesKitchenFlow(o) ? "KOT can only be sent from OPEN state" : "Takeaway KOT can only be sent after payment (PAID)");
        }
      }
      case SERVED -> {
        if (o.status != Order.Status.KOT_SENT) {
          throw BusinessException.invalidOrderTransition(o.status.name(), "SERVED", "Order must be in KOT_SENT state first");
        }
        deductIngredientsFromStock(o);
      }
      case CANCELLED -> validateCancellation(o);
      default -> throw BusinessException.invalidOrderTransition(
        o.status.name(), newStatus.name(), "Use the bill, payment or void actions for this change");
    }

    o.status = newStatus;
    o.updatedAt = Instant.now();
    orderRepository.persist(o);

    integrationService.updateExternalStatus(o, newStatus);

    audit.record("ORDER_STATUS_UPDATED", o.outletId, "Order", o.id, "Status changed to " + statusVal);

    return get(orderId);
  }

  private void validateCancellation(final Order o) {
    // Plain cancel is only for orders nothing has happened to yet. Anything later is a void (reason required).
    if (o.status != Order.Status.OPEN) {
      throw BusinessException.invalidOrderTransition(o.status.name(), "CANCELLED", "Only OPEN orders can be cancelled; use void for later states");
    }
  }

  @Transactional
  public PaymentResponse pay(final String orderId, final PaymentCreateRequest req) {
    return payWithIdempotency(orderId, req, null);
  }

  @Transactional
  public PaymentResponse payWithIdempotency(final String orderId, final PaymentCreateRequest req, final String idempotencyKey) {
    appLogger.info(LOG, "Processing payment for order %s, method=%s, amount=%s", orderId, req.method(), req.amount());
    final Order o = getOrderForOutlet(orderId);

    final String tenantId = guards.requireTenant();
    final String requestFingerprint = RequestHash.sha256Hex(orderId + ":" + req.method() + ":" + req.amount());

    // Replay if already completed (checked first so a retry of a successful payment still returns it).
    // If anything below throws, the whole transaction rolls back, including the key reservation.
    final var replay = idempotency.checkOrReserve(tenantId, OP_PAY, idempotencyKey, requestFingerprint);
    if (replay.isPresent()) {
      final String paymentId = replay.get().resultRef();
      final Payment existing = paymentRepository.findByIdAndOrder(paymentId, o.id)
        .orElseThrow(() -> ResourceNotFoundException.payment(paymentId));
      audit.record("PAYMENT_REPLAY", o.outletId, "Payment", existing.id, "orderId=" + o.id);
      return new PaymentResponse(existing.id, existing.orderId, existing.method.name(), existing.amount, existing.status.name());
    }

    if (o.status == Order.Status.PAID) {
      throw BusinessException.invalidOrderTransition("PAID", "PAID", "Order is already paid");
    }
    if (o.status != Order.Status.BILLED) {
      throw BusinessException.orderMustBeBilled();
    }
    if (req.amount() == null || req.amount().compareTo(BigDecimal.ZERO) <= 0) {
      throw ValidationException.invalidInput("Payment amount must be greater than zero");
    }
    final List<Payment> captured = paymentRepository.listByOrder(o.id).stream()
      .filter(x -> x.status == Payment.Status.CAPTURED)
      .toList();
    final BigDecimal alreadyPaid = captured.stream().map(x -> x.amount).reduce(moneyZero(), BigDecimal::add);
    final BigDecimal due = money(o.grandTotal).subtract(alreadyPaid);

    // Self-heal: the bill was already paid in full but the order never moved to PAID (older payment path).
    // Close it now instead of rejecting, and do not take a second payment.
    if (!captured.isEmpty() && due.signum() <= 0) {
      final Payment last = captured.get(captured.size() - 1);
      o.status = Order.Status.PAID;
      o.updatedAt = Instant.now();
      orderRepository.persist(o);
      integrationService.updateExternalStatus(o, Order.Status.PAID);
      audit.record("ORDER_SETTLED_ON_RETRY", o.outletId, "Order", o.id,
        "Already fully paid (" + alreadyPaid + "); marked PAID without a new payment");
      idempotency.markCompleted(tenantId, OP_PAY, idempotencyKey, requestFingerprint, last.id);
      return new PaymentResponse(last.id, last.orderId, last.method.name(), last.amount, last.status.name());
    }
    if (money(req.amount()).compareTo(due) > 0) {
      throw ValidationException.invalidInput("Amount exceeds the amount due (" + due + ")");
    }

    final Payment p = new Payment();
    p.id = Ids.uuid();
    p.orderId = o.id;
    p.method = parsePaymentMethod(req.method());
    p.amount = money(req.amount());
    p.clientId = tenantId; // In POS context, tenantId is the clientId
    p.status = Payment.Status.CAPTURED;
    p.createdAt = Instant.now();
    paymentRepository.persist(p);

    audit.record("PAYMENT_CAPTURED", o.outletId, "Payment", p.id, "orderId=" + o.id + ", method=" + p.method.name());

    // Mark idempotency completed with payment id
    idempotency.markCompleted(tenantId, OP_PAY, idempotencyKey, requestFingerprint, p.id);

    // Update order status if fully paid
    final BigDecimal paid = paymentRepository.listByOrder(o.id).stream()
      .filter(x -> x.status == Payment.Status.CAPTURED)
      .map(x -> x.amount)
      .reduce(moneyZero(), BigDecimal::add);

    if (paid.compareTo(o.grandTotal) >= 0) {
      o.status = Order.Status.PAID;
      o.updatedAt = Instant.now();
      orderRepository.persist(o);
      integrationService.updateExternalStatus(o, Order.Status.PAID);
    }

    return new PaymentResponse(p.id, p.orderId, p.method.name(), p.amount, p.status.name());
  }

  public OrderResponse get(final String orderId) {
    final Order o = getOrderForOutlet(orderId);
    final List<OrderItemResponse> items = orderItemRepository.listByOrder(o.id).stream()
      .map(this::toResponse)
      .toList();
    return toResponse(o, items);
  }

  public List<OrderResponse> listActive(final String outletIdParam) {
    final String outletId = (outletIdParam != null && !outletIdParam.isBlank()) ? outletIdParam : claimRequired("outletId");
    guards.requireOutletInTenant(outletId);
    return orderRepository.list("outletId = ?1 and status in ?2 order by createdAt desc", outletId,
        List.of(Order.Status.OPEN, Order.Status.KOT_SENT, Order.Status.SERVED, Order.Status.BILLED))
      .stream()
      .map(o -> toResponse(o, orderItemRepository.listByOrder(o.id).stream().map(this::toResponse).toList()))
      .toList();
  }

  public List<OrderResponse> listRecent(final Integer limit, final String outletIdParam) {
    final String outletId = (outletIdParam != null && !outletIdParam.isBlank()) ? outletIdParam : claimRequired("outletId");
    final Outlet outlet = guards.requireOutletInTenant(outletId);

    // Auto-migration: If outlet has no clientId but user accessing it does,
    // and this user is the owner, or part of the same client admin group.
    final String cid = claim("clientId");
    if (outlet.clientId == null && cid != null && !cid.isBlank()) {
        final String sub = claim("sub");
        if (sub != null && sub.equals(outlet.ownerId)) {
            outlet.clientId = cid;
            outletRepository.persist(outlet);
            audit.record("OUTLET_CLIENT_MIGRATED", outletId, "Outlet", outletId, "Migrated to clientId: " + cid);
        }
    }

    final int lim = (limit == null || limit <= 0 || limit > 200) ? 50 : limit;

    return orderRepository.listRecentByOutlet(outletId, lim).stream()
      .map(o -> toResponse(o, orderItemRepository.listByOrder(o.id).stream().map(this::toResponse).toList()))
      .toList();
  }

  public List<OrderResponse> listByRange(final String outletIdParam, final Instant start, final Instant end) {
    final String outletId = (outletIdParam != null && !outletIdParam.isBlank()) ? outletIdParam : claimRequired("outletId");
    final Outlet outlet = guards.requireOutletInTenant(outletId);

    // Auto-migration: If outlet has no clientId but user accessing it does,
    // and this user is the owner.
    final String cid = claim("clientId");
    if (outlet.clientId == null && cid != null && !cid.isBlank()) {
        final String sub = claim("sub");
        if (sub != null && sub.equals(outlet.ownerId)) {
            outlet.clientId = cid;
            outletRepository.persist(outlet);
        }
    }

    return orderRepository.listByOutletAndDateRange(outletId, start, end).stream()
      .map(o -> toResponse(o, orderItemRepository.listByOrder(o.id).stream().map(this::toResponse).toList()))
      .toList();
  }

  /**
   * Hard delete is only for orders that never went anywhere: OPEN or CANCELLED, with no payments.
   * Everything else must be voided so the financial record is kept.
   */
  @Transactional
  public void delete(final String orderId) {
    final Order o = getOrderForOutlet(orderId);

    final List<Payment> payments = paymentRepository.listByOrder(o.id);
    if (!payments.isEmpty()) {
      throw BusinessException.orderNotEditable(o.id, "Has payments, so it cannot be deleted");
    }
    if (o.status != Order.Status.OPEN && o.status != Order.Status.CANCELLED) {
      throw BusinessException.orderNotEditable(o.id, "Already " + o.status.name() + "; only open or voided orders can be deleted. Void it first");
    }

    for (final OrderItem item : orderItemRepository.listByOrder(o.id)) {
      orderItemRepository.delete(item);
    }
    orderRepository.delete(o);

    audit.record("ORDER_DELETED", o.outletId, "Order", o.id, "Order deleted");
  }

  /**
   * Voids an order that is not paid: status becomes CANCELLED, items are cancelled, the reason is kept
   * on the order and in the audit log. OPEN orders can be voided by any POS user; once the kitchen has
   * the order (KOT_SENT and later) a manager or admin is required. Paid orders need a refund (not supported yet).
   */
  @Transactional
  public OrderResponse voidOrder(final String orderId, final String reason) {
    if (reason == null || reason.isBlank()) {
      throw ValidationException.invalidInput("A reason is required to void an order");
    }
    final Order o = getOrderForOutlet(orderId);
    if (o.status == Order.Status.CANCELLED) {
      throw BusinessException.invalidOrderTransition("CANCELLED", "CANCELLED", "Order is already cancelled");
    }
    if (o.status == Order.Status.PAID) {
      throw BusinessException.invalidOrderTransition("PAID", "CANCELLED", "Paid orders need a refund, not a void");
    }
    if (!paymentRepository.listByOrder(o.id).isEmpty()) {
      throw BusinessException.invalidOrderTransition(o.status.name(), "CANCELLED", "Order has payments; refund it instead");
    }
    if (o.status != Order.Status.OPEN
        && !(identity.hasRole("MANAGER") || identity.hasRole("ADMIN") || identity.hasRole("CLIENT_ADMIN") || identity.hasRole("TENANT_ADMIN"))) {
      throw BusinessException.invalidOrderTransition(o.status.name(), "CANCELLED", "Only a manager or admin can void an order that is already with the kitchen");
    }

    for (final OrderItem oi : orderItemRepository.listByOrder(o.id)) {
      if (oi.status == OrderItem.Status.OPEN) {
        oi.status = OrderItem.Status.CANCELLED;
        orderItemRepository.persist(oi);
      }
    }
    final String previous = o.status.name();
    o.status = Order.Status.CANCELLED;
    final String note = "[VOID: " + reason.trim() + "]";
    o.notes = ((o.notes == null ? "" : o.notes + " ") + note);
    if (o.notes.length() > 500) o.notes = o.notes.substring(0, 500);
    o.updatedAt = Instant.now();
    orderRepository.persist(o);

    integrationService.updateExternalStatus(o, Order.Status.CANCELLED);
    audit.record("ORDER_VOIDED", o.outletId, "Order", o.id, "Voided from " + previous + ", reason: " + reason.trim());
    return get(orderId);
  }

  /**
   * Applies (replaces) a discount on an order that has not been billed yet.
   * type = FLAT (amount in currency) or PERCENT (of subtotal). A reason is mandatory and audited.
   * Pass value = 0 to remove the discount.
   */
  @Transactional
  public OrderResponse applyDiscount(final String orderId, final String type, final BigDecimal value, final String reason) {
    final Order o = getOrderForOutlet(orderId);
    ensureCanEdit(o);
    if (o.status == Order.Status.BILLED) {
      throw BusinessException.orderNotEditable(o.id, "Order is already billed; discounts must be applied before billing");
    }
    if (value == null || value.compareTo(BigDecimal.ZERO) < 0) {
      throw ValidationException.invalidInput("Discount value must be zero or positive");
    }
    final boolean removing = value.compareTo(BigDecimal.ZERO) == 0;
    if (!removing && (reason == null || reason.isBlank())) {
      throw ValidationException.invalidInput("A reason is required for a discount");
    }

    recomputeTotals(o);
    final BigDecimal subtotal = o.subtotal == null ? moneyZero() : o.subtotal;
    final BigDecimal amount;
    if (removing) {
      amount = moneyZero();
    } else if ("PERCENT".equalsIgnoreCase(type)) {
      if (value.compareTo(new BigDecimal("100")) > 0) {
        throw ValidationException.invalidInput("Percentage cannot exceed 100");
      }
      amount = money(subtotal.multiply(value).divide(new BigDecimal("100"), 2, RoundingMode.HALF_UP));
    } else if ("FLAT".equalsIgnoreCase(type)) {
      amount = money(value);
    } else {
      throw ValidationException.invalidStatus(String.valueOf(type), "FLAT, PERCENT");
    }
    if (amount.compareTo(subtotal) > 0) {
      throw ValidationException.invalidInput("Discount cannot exceed the order subtotal");
    }

    o.discountTotal = amount;
    o.grandTotal = money(o.subtotal.add(o.taxTotal == null ? moneyZero() : o.taxTotal).subtract(amount));
    o.updatedAt = Instant.now();
    orderRepository.persist(o);

    audit.record("ORDER_DISCOUNT", o.outletId, "Order", o.id,
      removing ? "Discount removed" : ("Discount " + amount + " (" + type + " " + value + ") reason: " + reason.trim()));
    return get(orderId);
  }

  /**
   * A discount is stored as an amount, so it goes stale when the items change (a 10% discount on 320 is
   * not 32 on 140). Clear it and let staff re-apply it on the new total.
   */
  private void clearDiscountOnItemChange(final Order o) {
    if (o.discountTotal != null && o.discountTotal.compareTo(BigDecimal.ZERO) > 0) {
      o.discountTotal = moneyZero();
      audit.record("ORDER_DISCOUNT_CLEARED", o.outletId, "Order", o.id, "Discount cleared because the items changed");
    }
  }

  private static boolean isActiveStatus(final Order.Status s) {
    return s == Order.Status.OPEN || s == Order.Status.KOT_SENT
      || s == Order.Status.SERVED || s == Order.Status.BILLED;
  }

  /** Moves a running dine-in order to another (vacant, active) table of the same outlet. */
  @Transactional
  public OrderResponse transferTable(final String orderId, final String targetTableId) {
    appLogger.info(LOG, "Transferring order %s to table %s", orderId, targetTableId);
    final Order o = getOrderForOutlet(orderId);
    ensureCanEdit(o);

    if (targetTableId == null || targetTableId.isBlank()) {
      throw ValidationException.missingField("tableId");
    }
    if (targetTableId.equals(o.tableId)) {
      throw ValidationException.invalidInput("Order is already on this table");
    }

    final DiningTable target = tableRepository.findByIdAndOutlet(targetTableId, o.outletId)
      .orElseThrow(() -> ResourceNotFoundException.generic("DiningTable", targetTableId));
    if (target.status != DiningTable.Status.ACTIVE) {
      throw ValidationException.invalidInput("Target table is not active");
    }

    final boolean occupied = orderRepository.list("outletId = ?1 and tableId = ?2", o.outletId, targetTableId)
      .stream().anyMatch(x -> isActiveStatus(x.status));
    if (occupied) {
      throw ValidationException.invalidInput("Target table already has a running order");
    }

    final String fromTable = o.tableId;
    o.tableId = targetTableId;
    o.orderType = Order.OrderType.DINE_IN;
    o.updatedAt = Instant.now();
    orderRepository.persist(o);

    audit.record("ORDER_TABLE_TRANSFERRED", o.outletId, "Order", o.id,
      "Order moved from table " + fromTable + " to " + targetTableId);
    return get(orderId);
  }

  /** Merges the source order (another running table) into the target order; the source order is cancelled. */
  @Transactional
  public OrderResponse mergeOrders(final String targetOrderId, final String sourceOrderId) {
    appLogger.info(LOG, "Merging order %s into %s", sourceOrderId, targetOrderId);
    if (targetOrderId.equals(sourceOrderId)) {
      throw ValidationException.invalidInput("Cannot merge an order into itself");
    }
    final Order target = getOrderForOutlet(targetOrderId);
    final Order source = getOrderForOutlet(sourceOrderId);
    ensureCanEdit(target);
    ensureCanEdit(source);

    if (!target.outletId.equals(source.outletId)) {
      throw ValidationException.invalidInput("Orders belong to different outlets");
    }
    if (target.status == Order.Status.BILLED || source.status == Order.Status.BILLED) {
      throw ValidationException.invalidInput("Billed orders cannot be merged");
    }

    for (final OrderItem oi : orderItemRepository.listByOrder(source.id)) {
      oi.orderId = target.id;
      orderItemRepository.persist(oi);
    }

    source.status = Order.Status.CANCELLED;
    source.subtotal = moneyZero();
    source.taxTotal = moneyZero();
    source.grandTotal = moneyZero();
    source.notes = ((source.notes == null ? "" : source.notes + " ") + "[merged into " + target.id + "]").trim();
    source.updatedAt = Instant.now();
    orderRepository.persist(source);

    recomputeTotals(target);

    audit.record("ORDER_MERGED", target.outletId, "Order", target.id,
      "Order " + source.id + " merged into " + target.id);
    return get(targetOrderId);
  }

  /** Client-supplied ids must look like a UUID so they cannot be used to inject odd keys. */
  private static String validClientId(final String id) {
    if (id == null || id.isBlank()) return null;
    if (!id.matches("^[0-9a-fA-F-]{36}$")) {
      throw ValidationException.invalidFormat("id", "UUID");
    }
    return id.toLowerCase();
  }

  /** An offline client records when the order was really taken; accept it only if it is plausible. */
  private static Instant trustedClientTime(final Instant clientTime) {
    final Instant now = Instant.now();
    if (clientTime == null || clientTime.isAfter(now) || clientTime.isBefore(now.minus(java.time.Duration.ofDays(7)))) {
      return now;
    }
    return clientTime;
  }

  private void recomputeTotals(final Order o) {
    final List<OrderItem> items = orderItemRepository.listByOrder(o.id);

    final BigDecimal subtotal = items.stream()
      .filter(i -> i.status != OrderItem.Status.CANCELLED)
      .map(i -> i.lineTotal)
      .reduce(moneyZero(), BigDecimal::add);

    o.subtotal = money(subtotal);
    if (o.taxTotal == null) o.taxTotal = moneyZero();
    if (o.discountTotal == null) o.discountTotal = moneyZero();
    if (o.discountTotal.compareTo(o.subtotal) > 0) o.discountTotal = o.subtotal; // items were cancelled after the discount

    o.grandTotal = money(o.subtotal.add(o.taxTotal).subtract(o.discountTotal));
    o.updatedAt = Instant.now();
    orderRepository.persist(o);
  }

  private void ensureCanEdit(final Order o) {
    if (o.status == Order.Status.PAID || o.status == Order.Status.CANCELLED) {
      throw BusinessException.orderNotEditable(o.id, o.status.name());
    }
  }

  private Order getOrderForOutlet(final String orderId) {
    // First, fetch the order by ID (works for both POS and Admin users)
    final Order o = orderRepository.findByIdOptional(orderId)
      .orElseThrow(() -> ResourceNotFoundException.order(orderId));

    // Get outletId from the order itself (not from JWT claims)
    // This allows Client Admin users to work with orders even if they don't have outletId in their JWT
    final String outletId = o.outletId;
    if (outletId == null || outletId.isBlank()) {
      throw ValidationException.invalidInput("Order has no outletId");
    }

    // Validate that the outlet belongs to the tenant
    final Outlet outlet = guards.requireOutletInTenant(outletId);

    // Defensive tenant check
    final String tenantId = guards.requireTenant();
    if (o.tenantId != null && !o.tenantId.isBlank() && !tenantId.equals(o.tenantId)) {
      // Allow it if it matches the outlet's ownerId (migration case)
      // This handles cases where orders were created when tenantId was resolved as ownerId, 
      // but now it's resolved as clientId.
      if (o.tenantId.equals(outlet.ownerId)) {
          // Auto-migrate order tenantId to current tenantId if possible
          o.tenantId = tenantId;
          orderRepository.persist(o);
          appLogger.info(LOG, "Auto-migrated order %s tenantId from %s (ownerId) to %s (clientId)", o.id, outlet.ownerId, tenantId);
      } else {
          throw AuthorizationException.tenantMismatch();
      }
    }

    return o;
  }

  private ShiftSession activeSession() {
    final String sessionId = claimRequired("sessionId");
    return sessionRepository.findActiveById(sessionId)
      .orElseThrow(AuthorizationException::sessionRevoked);
  }

  private String employeeId() {
    if (identity.getPrincipal() == null || identity.getPrincipal().getName() == null || identity.getPrincipal().getName().isBlank()) {
      return null; // Return null for admin access instead of throwing exception
    }
    return identity.getPrincipal().getName();
  }

  private String claimRequired(final String name) {
    final String v = claim(name);
    if (v == null || v.isBlank()) {
      throw ValidationException.missingField(name);
    }
    return v;
  }

  private String claim(final String name) {
    // Prefer JSON web token claims for reliability
    if (jwt != null) {
      try {
        final Object c = jwt.getClaim(name);
        if (c != null) {
          final String s = c.toString();
          if (!s.isBlank()) return s;
        }
      } catch (final Exception ignored) {
        // fall through
      }
    }

    // Fallback to SecurityIdentity attributes (older behavior)
    final Object v = identity.getAttributes().get(name);
    return v == null ? null : v.toString();
  }

  private static Order.OrderType parseOrderType(final String value) {
    try {
      return Order.OrderType.valueOf(value);
    } catch (final Exception ex) {
      throw ValidationException.invalidStatus(value, "DINE_IN, TAKEAWAY, DELIVERY");
    }
  }

  private static Payment.Method parsePaymentMethod(final String value) {
    try {
      return Payment.Method.valueOf(value);
    } catch (final Exception ex) {
      throw ValidationException.invalidStatus(value, "CASH, CARD, UPI, GATEWAY");
    }
  }

  private static BigDecimal moneyZero() {
    return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
  }

  private static BigDecimal money(final BigDecimal v) {
    if (v == null) return moneyZero();
    return v.setScale(2, RoundingMode.HALF_UP);
  }

  private OrderItemResponse toResponse(final OrderItem i) {
    final String imageUrl = menuItemImageRepository.listByMenuItem(i.itemId).stream()
      .filter(img -> img.isPrimary)
      .findFirst()
      .or(() -> menuItemImageRepository.listByMenuItem(i.itemId).stream().findFirst())
      .map(img -> img.imageUrl)
      .orElse(null);

    return new OrderItemResponse(i.id, i.itemId, i.itemName, i.qty, i.unitPrice, i.lineTotal, i.status.name(), imageUrl);
  }

  private OrderResponse toResponse(final Order o, final List<OrderItemResponse> items) {
    final String outletName = outletRepository.findByIdOptional(o.outletId)
        .map(outlet -> outlet.name)
        .orElse("Unknown Store");

    String tableName = null;
    if (o.tableId != null && !o.tableId.isBlank()) {
        tableName = tableRepository.findByIdOptional(o.tableId)
            .map(t -> t.displayName != null ? t.displayName : t.tableCode)
            .orElse(null);
    }

    return new OrderResponse(
      o.id,
      o.outletId,
      o.deviceId,
      o.shiftId,
      o.employeeId,
      o.tableId,
      tableName,
      o.orderType.name(),
      o.status.name(),
      o.subtotal,
      o.taxTotal,
      o.discountTotal,
      o.grandTotal,
      o.notes,
      o.createdAt,
      outletName,
      o.sourceChannel != null ? o.sourceChannel.name() : "FOODGRID",
      o.externalOrderId,
      items
    );
  }
}
