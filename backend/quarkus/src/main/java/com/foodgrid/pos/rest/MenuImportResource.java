package com.foodgrid.pos.rest;

import com.foodgrid.pos.dto.MenuImportDto;
import com.foodgrid.pos.service.MenuImportService;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;

@Path("/api/v1/admin/outlets/{outletId}/menu/import")
@Consumes(MediaType.APPLICATION_JSON)
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({"ADMIN", "MANAGER", "TENANT_ADMIN", "CLIENT_ADMIN"})
public class MenuImportResource {

  @Inject MenuImportService service;

  @POST
  public MenuImportDto.Result importMenu(
      @PathParam("outletId") final String outletId,
      @QueryParam("dryRun") @DefaultValue("true") final boolean dryRun,
      final MenuImportDto.Request request) {
    return service.importMenu(outletId, request, dryRun);
  }
}
