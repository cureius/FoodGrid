package com.foodgrid.pos.service;

import com.foodgrid.common.exception.BusinessException;
import com.foodgrid.common.exception.ResourceNotFoundException;
import com.foodgrid.common.exception.ValidationException;
import com.foodgrid.common.security.TenantGuards;
import com.foodgrid.common.util.Ids;
import com.foodgrid.pos.dto.OrderTypePricingDto;
import com.foodgrid.pos.model.MenuItem;
import com.foodgrid.pos.model.MenuItemOrderTypePrice;
import com.foodgrid.pos.model.Order;
import com.foodgrid.pos.repo.MenuItemOrderTypePriceRepository;
import com.foodgrid.pos.repo.MenuItemRepository;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import org.eclipse.microprofile.config.inject.ConfigProperty;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Resolves the effective price / availability of a menu item for an order type.
 * Guarded by {@code foodgrid.order-type-pricing.enabled} so the code is inert until the
 * {@code menu_item_order_type_prices} table exists (see changelog 18).
 */
@ApplicationScoped
public class OrderTypePricingService {

  private static final Set<String> TYPES = Set.of("DINE_IN", "TAKEAWAY", "DELIVERY");

  @ConfigProperty(name = "foodgrid.order-type-pricing.enabled", defaultValue = "false")
  boolean enabled;

  @Inject MenuItemOrderTypePriceRepository repository;
  @Inject MenuItemRepository menuItemRepository;
  @Inject TenantGuards guards;

  public boolean isEnabled() {
    return enabled;
  }

  /** Effective unit price for the item on this order; falls back to base price. */
  public BigDecimal priceFor(final MenuItem item, final Order.OrderType orderType) {
    if (!enabled || orderType == null) return item.basePrice;
    return repository.findByItemAndType(item.id, orderType.name())
      .map(r -> r.price != null ? r.price : item.basePrice)
      .orElse(item.basePrice);
  }

  public boolean isAvailable(final MenuItem item, final Order.OrderType orderType) {
    if (!enabled || orderType == null) return true;
    return repository.findByItemAndType(item.id, orderType.name())
      .map(r -> r.available)
      .orElse(true);
  }

  public OrderTypePricingDto.OutletResponse listForOutlet(final String outletId) {
    guards.requireOutletInTenant(outletId);
    if (!enabled) return new OrderTypePricingDto.OutletResponse(false, List.of());
    final List<OrderTypePricingDto.Entry> entries = new ArrayList<>();
    for (final MenuItemOrderTypePrice r : repository.listByOutlet(outletId)) {
      entries.add(new OrderTypePricingDto.Entry(r.menuItemId, r.orderType, r.price, r.available));
    }
    return new OrderTypePricingDto.OutletResponse(true, entries);
  }

  /** Replaces all overrides of one item. Entries equal to the default (no price, available) are not stored. */
  @Transactional
  public OrderTypePricingDto.OutletResponse replaceForItem(
      final String outletId, final String itemId, final OrderTypePricingDto.ItemUpdateRequest req) {
    guards.requireOutletInTenant(outletId);
    if (!enabled) {
      throw BusinessException.integrationSyncFailed("order-type-pricing", "Order-type pricing is not enabled");
    }
    final MenuItem item = menuItemRepository.findByIdAndOutlet(itemId, outletId)
      .orElseThrow(() -> ResourceNotFoundException.menuItem(itemId));

    final List<OrderTypePricingDto.ItemEntry> entries = req == null || req.entries() == null ? List.of() : req.entries();
    final Set<String> seen = new java.util.HashSet<>();
    for (final OrderTypePricingDto.ItemEntry e : entries) {
      if (e.orderType() == null || !TYPES.contains(e.orderType())) {
        throw ValidationException.invalidStatus(String.valueOf(e.orderType()), "DINE_IN, TAKEAWAY, DELIVERY");
      }
      if (!seen.add(e.orderType())) {
        throw ValidationException.invalidInput("Duplicate order type: " + e.orderType());
      }
      if (e.price() != null && e.price().compareTo(BigDecimal.ZERO) < 0) {
        throw ValidationException.invalidInput("Price cannot be negative");
      }
    }

    repository.deleteByMenuItem(item.id);
    repository.flush();
    final Instant now = Instant.now();
    for (final OrderTypePricingDto.ItemEntry e : entries) {
      final boolean available = e.available() == null || e.available();
      if (e.price() == null && available) continue;
      final MenuItemOrderTypePrice r = new MenuItemOrderTypePrice();
      r.id = Ids.uuid();
      r.outletId = outletId;
      r.menuItemId = item.id;
      r.orderType = e.orderType();
      r.price = e.price() == null ? null : e.price().setScale(2, RoundingMode.HALF_UP);
      r.available = available;
      r.createdAt = now;
      r.updatedAt = now;
      repository.persist(r);
    }
    return listForOutlet(outletId);
  }
}
