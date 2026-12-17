package com.foodgrid.pos.repo;

import com.foodgrid.pos.model.MenuItemOrderTypePrice;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

import java.util.List;
import java.util.Optional;

@ApplicationScoped
public class MenuItemOrderTypePriceRepository implements PanacheRepositoryBase<MenuItemOrderTypePrice, String> {
  public List<MenuItemOrderTypePrice> listByOutlet(String outletId) {
    return list("outletId", outletId);
  }

  public List<MenuItemOrderTypePrice> listByMenuItem(String menuItemId) {
    return list("menuItemId", menuItemId);
  }

  public Optional<MenuItemOrderTypePrice> findByItemAndType(String menuItemId, String orderType) {
    return find("menuItemId = ?1 and orderType = ?2", menuItemId, orderType).firstResultOptional();
  }

  public long deleteByMenuItem(String menuItemId) {
    return delete("menuItemId", menuItemId);
  }
}
