package com.foodgrid.pos.rest;

import com.foodgrid.pos.dto.*;
import com.foodgrid.pos.service.OrderPosService;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;

import java.util.List;

@Path("/api/v1/pos/orders")
@Consumes(MediaType.APPLICATION_JSON)
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({"CASHIER","MANAGER","ADMIN", "CLIENT_ADMIN", "EMPLOYEE"})
public class OrderPosResource {

  @Inject OrderPosService orderPosService;

  @POST
  public OrderResponse create(@Valid final OrderCreateRequest request, @QueryParam("outletId") final String outletId) {
    return orderPosService.create(request, outletId);
  }

  @GET
  @Path("/{orderId}")
  public OrderResponse get(@PathParam("orderId") final String orderId) {
    return orderPosService.get(orderId);
  }

  @GET
  public List<OrderResponse> list(
      @QueryParam("limit") final Integer limit,
      @QueryParam("outletId") final String outletId,
      @QueryParam("startDate") final String startDate,
      @QueryParam("endDate") final String endDate,
      @QueryParam("active") final Boolean active) {
    if (Boolean.TRUE.equals(active)) {
      return orderPosService.listActive(outletId);
    }
    if (startDate != null && !startDate.isBlank() && endDate != null && !endDate.isBlank()) {
      return orderPosService.listByRange(outletId, java.time.Instant.parse(startDate), java.time.Instant.parse(endDate));
    }
    return orderPosService.listRecent(limit, outletId);
  }

  @POST
  @Path("/{orderId}/items")
  public OrderResponse addItem(@PathParam("orderId") final String orderId, @Valid final OrderAddItemRequest request) {
    return orderPosService.addItem(orderId, request);
  }

  @DELETE
  @Path("/{orderId}/items/{orderItemId}")
  public OrderResponse cancelItem(@PathParam("orderId") final String orderId, @PathParam("orderItemId") final String orderItemId) {
    return orderPosService.cancelItem(orderId, orderItemId);
  }

  @POST
  @Path("/{orderId}/bill")
  public OrderResponse bill(@PathParam("orderId") final String orderId) {
    return orderPosService.bill(orderId);
  }

  @POST
  @Path("/{orderId}/payments")
  public PaymentResponse pay(
    @PathParam("orderId") final String orderId,
    @HeaderParam("Idempotency-Key") final String idempotencyKey,
    @Valid final PaymentCreateRequest request
  ) {
    return orderPosService.payWithIdempotency(orderId, request, idempotencyKey);
  }

  @POST
  @Path("/{orderId}/serve")
  public OrderResponse markServed(@PathParam("orderId") final String orderId) {
    return orderPosService.markServed(orderId);
  }

  @DELETE
  @Path("/{orderId}")
  public void delete(@PathParam("orderId") final String orderId) {
    orderPosService.delete(orderId);
  }

  @POST
  @Path("/{orderId}/status/{status}")
  @Consumes(MediaType.WILDCARD)
  public OrderResponse updateStatus(
      @PathParam("orderId") final String orderId,
      @PathParam("status") final String status) {
    return orderPosService.updateStatus(orderId, status);
  }

  @PATCH
  @Path("/{orderId}/items/{itemId}/status/{status}")
  public OrderResponse updateItemStatus(
      @PathParam("orderId") final String orderId,
      @PathParam("itemId") final String itemId,
      @PathParam("status") final String status) {
    return orderPosService.updateItemStatus(orderId, itemId, status);
  }

  public record TransferTableRequest(String tableId) {}

  public record MergeOrderRequest(String sourceOrderId) {}

  @POST
  @Path("/{orderId}/transfer-table")
  public OrderResponse transferTable(@PathParam("orderId") final String orderId, final TransferTableRequest request) {
    return orderPosService.transferTable(orderId, request == null ? null : request.tableId());
  }

  @POST
  @Path("/{orderId}/merge")
  public OrderResponse merge(@PathParam("orderId") final String orderId, final MergeOrderRequest request) {
    return orderPosService.mergeOrders(orderId, request == null ? null : request.sourceOrderId());
  }

  public record DiscountRequest(String type, java.math.BigDecimal value, String reason) {}

  @POST
  @Path("/{orderId}/discount")
  public OrderResponse discount(@PathParam("orderId") final String orderId, final DiscountRequest request) {
    if (request == null) throw new BadRequestException("Request body required");
    return orderPosService.applyDiscount(orderId, request.type(), request.value(), request.reason());
  }

  public record VoidRequest(String reason) {}

  @POST
  @Path("/{orderId}/void")
  public OrderResponse voidOrder(@PathParam("orderId") final String orderId, final VoidRequest request) {
    return orderPosService.voidOrder(orderId, request == null ? null : request.reason());
  }
}
