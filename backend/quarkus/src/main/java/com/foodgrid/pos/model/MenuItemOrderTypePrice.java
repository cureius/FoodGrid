package com.foodgrid.pos.model;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * Per order-type override for a menu item. No row means "inherit": base price, available.
 * A row may override the price (price != null), hide the item for that order type (available = false), or both.
 */
@Entity
@Table(
  name = "menu_item_order_type_prices",
  uniqueConstraints = @UniqueConstraint(name = "uq_menu_item_order_type", columnNames = {"menu_item_id", "order_type"})
)
public class MenuItemOrderTypePrice extends PanacheEntityBase {
  @Id
  @Column(length = 36)
  public String id;

  @Column(name = "outlet_id", nullable = false, length = 36)
  public String outletId;

  @Column(name = "menu_item_id", nullable = false, length = 36)
  public String menuItemId;

  @Column(name = "order_type", nullable = false, length = 20)
  public String orderType;

  @Column(precision = 12, scale = 2)
  public BigDecimal price;

  @Column(nullable = false)
  public boolean available = true;

  @Column(name = "created_at")
  public Instant createdAt;

  @Column(name = "updated_at")
  public Instant updatedAt;
}
