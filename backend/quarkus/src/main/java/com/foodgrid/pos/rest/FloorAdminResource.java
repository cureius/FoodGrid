package com.foodgrid.pos.rest;

import com.foodgrid.pos.dto.DiningTableResponse;
import com.foodgrid.pos.dto.FloorDto.*;
import com.foodgrid.pos.service.FloorAdminService;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;

import java.util.List;

@Path("/api/v1/admin/outlets/{outletId}/floors")
@Consumes(MediaType.APPLICATION_JSON)
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({"ADMIN", "MANAGER", "EMPLOYEE"})
public class FloorAdminResource {

  @Inject FloorAdminService service;

  @GET
  public List<FloorResponse> list(@PathParam("outletId") String outletId) {
    return service.list(outletId);
  }

  @POST
  public FloorResponse create(@PathParam("outletId") String outletId, @Valid FloorUpsertRequest req) {
    return service.create(outletId, req);
  }

  @PUT
  @Path("/{floorId}")
  public FloorResponse update(@PathParam("outletId") String outletId, @PathParam("floorId") String floorId, @Valid FloorUpsertRequest req) {
    return service.update(outletId, floorId, req);
  }

  @DELETE
  @Path("/{floorId}")
  public void delete(@PathParam("outletId") String outletId, @PathParam("floorId") String floorId) {
    service.delete(outletId, floorId);
  }

  /** Saves the drawn walls and the table placement of one floor atomically; returns all tables of the outlet. */
  @PUT
  @Path("/{floorId}/layout")
  public List<DiningTableResponse> saveLayout(@PathParam("outletId") String outletId, @PathParam("floorId") String floorId, @Valid FloorLayoutRequest req) {
    return service.saveLayout(outletId, floorId, req);
  }
}
