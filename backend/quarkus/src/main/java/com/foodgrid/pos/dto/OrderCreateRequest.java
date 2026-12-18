package com.foodgrid.pos.dto;

import java.time.Instant;
import java.util.List;

import jakarta.validation.constraints.NotBlank;

/**
 * {@code id} and {@code clientCreatedAt} are optional and only sent by offline-capable clients:
 * the client generates the order id up front so later queued calls (add item, bill, pay) can refer to it,
 * and replaying the same create is idempotent.
 */
public record OrderCreateRequest(
  @NotBlank String orderType,
  String tableId,
  String customerName,
  List<OrderAddItemRequest> orderItems,
  String notes,
  String id,
  Instant clientCreatedAt
) {}
