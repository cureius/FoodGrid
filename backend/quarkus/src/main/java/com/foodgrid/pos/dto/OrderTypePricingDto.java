package com.foodgrid.pos.dto;

import java.math.BigDecimal;
import java.util.List;

public final class OrderTypePricingDto {
  private OrderTypePricingDto() {}

  /** One override row. price == null means "use base price". */
  public record Entry(String menuItemId, String orderType, BigDecimal price, boolean available) {}

  /** Response for an outlet: enabled=false means the feature switch is off and entries is empty. */
  public record OutletResponse(boolean enabled, List<Entry> entries) {}

  public record ItemEntry(String orderType, BigDecimal price, Boolean available) {}

  public record ItemUpdateRequest(List<ItemEntry> entries) {}
}
