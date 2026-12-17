package com.foodgrid.pos.dto;

import java.math.BigDecimal;
import java.util.List;

public final class MenuImportDto {
  private MenuImportDto() {}

  /** One menu line from a spreadsheet (e.g. a Petpooja menu export). */
  public record Row(String category, String name, BigDecimal price, Boolean veg, String description, Boolean active) {}

  public record Request(List<Row> rows) {}

  public record RowError(int row, String name, String message) {}

  public record Result(
    boolean dryRun,
    int categoriesCreated,
    int itemsCreated,
    int itemsUpdated,
    int itemsUnchanged,
    List<RowError> errors
  ) {}
}
