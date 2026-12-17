package com.foodgrid.pos.rest;

import com.foodgrid.pos.dto.OrderTypePricingDto;
import com.foodgrid.pos.service.OrderTypePricingService;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;

@Path("/api/v1/admin/outlets/{outletId}/menu/order-type-pricing")
@Consumes(MediaType.APPLICATION_JSON)
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({"ADMIN", "MANAGER", "TENANT_ADMIN", "CLIENT_ADMIN", "CASHIER", "EMPLOYEE"})
public class OrderTypePricingResource {

  @Inject OrderTypePricingService service;

  @GET
  public OrderTypePricingDto.OutletResponse list(@PathParam("outletId") final String outletId) {
    return service.listForOutlet(outletId);
  }

  @PUT
  @Path("/items/{itemId}")
  @RolesAllowed({"ADMIN", "MANAGER", "TENANT_ADMIN", "CLIENT_ADMIN"})
  public OrderTypePricingDto.OutletResponse replace(
      @PathParam("outletId") final String outletId,
      @PathParam("itemId") final String itemId,
      final OrderTypePricingDto.ItemUpdateRequest request) {
    return service.replaceForItem(outletId, itemId, request);
  }
}
