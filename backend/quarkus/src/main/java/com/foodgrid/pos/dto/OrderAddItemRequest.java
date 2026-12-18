package com.foodgrid.pos.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;

/** {@code id} is optional: offline-capable clients supply it so a replayed add-item is idempotent. */
public record OrderAddItemRequest(
  @NotBlank String itemId,
  @NotNull BigDecimal qty,
  String id
) {}
