package com.foodgrid.pos.service;

import com.foodgrid.common.security.TenantGuards;
import com.foodgrid.common.util.Ids;
import com.foodgrid.common.exception.ValidationException;
import com.foodgrid.pos.dto.MenuImportDto;
import com.foodgrid.pos.model.MenuCategory;
import com.foodgrid.pos.model.MenuItem;
import com.foodgrid.pos.repo.MenuCategoryRepository;
import com.foodgrid.pos.repo.MenuItemRepository;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

/**
 * Bulk menu import (migrating from another POS). Idempotent: categories are matched by name and
 * items by name within a category, so re-importing the same file updates prices instead of duplicating.
 * With dryRun=true nothing is written and the result shows what would happen.
 */
@ApplicationScoped
public class MenuImportService {

  private static final int MAX_ROWS = 5000;

  @Inject MenuCategoryRepository categoryRepository;
  @Inject MenuItemRepository itemRepository;
  @Inject TenantGuards guards;

  @Transactional
  public MenuImportDto.Result importMenu(final String outletId, final MenuImportDto.Request req, final boolean dryRun) {
    guards.requireOutletInTenant(outletId);
    final List<MenuImportDto.Row> rows = req == null || req.rows() == null ? List.of() : req.rows();
    if (rows.isEmpty()) throw ValidationException.invalidInput("No rows to import");
    if (rows.size() > MAX_ROWS) throw ValidationException.invalidInput("Too many rows (max " + MAX_ROWS + ")");

    final Map<String, MenuCategory> categories = new HashMap<>();
    for (final MenuCategory c : categoryRepository.listByOutlet(outletId)) categories.put(key(c.name), c);

    // existing items keyed by categoryId|name
    final Map<String, MenuItem> items = new HashMap<>();
    for (final MenuItem i : itemRepository.listByOutlet(outletId)) items.put(itemKey(i.categoryId, i.name), i);

    final List<MenuImportDto.RowError> errors = new ArrayList<>();
    int catCreated = 0, created = 0, updated = 0, unchanged = 0;
    int sort = categories.size();
    final Date now = new Date();

    for (int idx = 0; idx < rows.size(); idx++) {
      final MenuImportDto.Row r = rows.get(idx);
      final int line = idx + 1;
      final String name = r.name() == null ? "" : r.name().trim();
      if (name.isEmpty()) { errors.add(new MenuImportDto.RowError(line, "", "Item name is missing")); continue; }
      if (name.length() > 160) { errors.add(new MenuImportDto.RowError(line, name, "Item name is too long")); continue; }
      if (r.price() == null || r.price().compareTo(BigDecimal.ZERO) < 0) {
        errors.add(new MenuImportDto.RowError(line, name, "Price is missing or negative")); continue;
      }
      final String catName = r.category() == null || r.category().isBlank() ? "Uncategorised" : r.category().trim();
      if (catName.length() > 120) { errors.add(new MenuImportDto.RowError(line, name, "Category name is too long")); continue; }

      MenuCategory cat = categories.get(key(catName));
      if (cat == null) {
        cat = new MenuCategory();
        cat.id = Ids.uuid();
        cat.outletId = outletId;
        cat.name = catName;
        cat.sortOrder = sort++;
        cat.status = MenuCategory.Status.ACTIVE;
        cat.createdAt = now;
        cat.updatedAt = now;
        if (!dryRun) categoryRepository.persist(cat);
        categories.put(key(catName), cat);
        catCreated++;
      }

      final BigDecimal price = r.price().setScale(2, RoundingMode.HALF_UP);
      final MenuItem existing = items.get(itemKey(cat.id, name));
      final MenuItem.Status status = r.active() != null && !r.active() ? MenuItem.Status.INACTIVE : MenuItem.Status.ACTIVE;
      if (existing == null) {
        final MenuItem i = new MenuItem();
        i.id = Ids.uuid();
        i.outletId = outletId;
        i.categoryId = cat.id;
        i.name = name;
        i.description = r.description() == null || r.description().isBlank() ? null : truncate(r.description().trim(), 500);
        i.isVeg = r.veg() != null && r.veg();
        i.basePrice = price;
        i.status = status;
        i.createdAt = now;
        i.updatedAt = now;
        if (!dryRun) itemRepository.persist(i);
        items.put(itemKey(cat.id, name), i);
        created++;
      } else {
        final boolean same = existing.basePrice.compareTo(price) == 0
          && existing.status == status
          && (r.veg() == null || existing.isVeg == r.veg());
        if (same) {
          unchanged++;
        } else {
          if (!dryRun) {
            existing.basePrice = price;
            existing.status = status;
            if (r.veg() != null) existing.isVeg = r.veg();
            existing.updatedAt = now;
            itemRepository.persist(existing);
          }
          updated++;
        }
      }
    }
    return new MenuImportDto.Result(dryRun, catCreated, created, updated, unchanged, errors);
  }

  private static String key(final String s) {
    return s == null ? "" : s.trim().toLowerCase(Locale.ROOT);
  }

  private static String itemKey(final String categoryId, final String name) {
    return (categoryId == null ? "" : categoryId) + "|" + key(name);
  }

  private static String truncate(final String s, final int max) {
    return s.length() <= max ? s : s.substring(0, max);
  }
}
