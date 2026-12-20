package com.foodgrid.support.rest;

import com.foodgrid.support.dto.SupportDtos.*;
import com.foodgrid.support.service.SupportService;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;

import java.util.List;

/** Customer-facing support API: restaurant owners and POS staff raise and follow their own tickets. */
@Path("/api/v1/support/tickets")
@Consumes(MediaType.APPLICATION_JSON)
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({"EMPLOYEE", "ADMIN", "CLIENT_ADMIN"})
public class SupportResource {
  @Inject SupportService service;

  @POST
  public TicketDto create(final TicketCreateRequest req) { return service.create(req); }

  @GET
  public List<TicketDto> list(@QueryParam("status") final String status) { return service.listMine(status); }

  @GET
  @Path("/unread-count")
  public UnreadCount unread() { return service.unreadMine(); }

  @GET
  @Path("/{id}")
  public TicketDto get(@PathParam("id") final String id) { return service.getMine(id); }

  @POST
  @Path("/{id}/reply")
  public TicketDto reply(@PathParam("id") final String id, final ReplyRequest req) { return service.replyMine(id, req); }

  @POST
  @Path("/{id}/close")
  public TicketDto close(@PathParam("id") final String id) { return service.closeMine(id); }
}
