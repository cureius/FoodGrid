package com.foodgrid.support.rest;

import com.foodgrid.support.dto.SupportDtos.*;
import com.foodgrid.support.service.SupportService;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;

import java.util.List;

/**
 * Platform support inbox (the super admin). Role annotation is only the first gate: every call also goes through
 * {@code PlatformGuard}, which checks the real token groups, because restaurant owners hold ADMIN too.
 */
@Path("/api/v1/internal/support")
@Consumes(MediaType.APPLICATION_JSON)
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({"ADMIN", "TENANT_ADMIN"})
public class SupportAdminResource {
  @Inject SupportService service;

  @GET
  @Path("/tickets")
  public List<TicketDto> list(@QueryParam("status") final String status, @QueryParam("priority") final String priority,
                              @QueryParam("category") final String category, @QueryParam("tenantId") final String tenantId,
                              @QueryParam("assignee") final String assignee,
                              @QueryParam("unread") @DefaultValue("false") final boolean unread,
                              @QueryParam("q") final String q) {
    return service.search(status, priority, category, tenantId, assignee, unread, q);
  }

  @GET
  @Path("/summary")
  public SupportSummary summary() { return service.summary(); }

  @GET
  @Path("/unread-count")
  public UnreadCount unread() { return service.unreadSupport(); }

  @GET
  @Path("/tickets/{id}")
  public TicketDto get(@PathParam("id") final String id) { return service.getForSupport(id); }

  @POST
  @Path("/tickets/{id}/reply")
  public TicketDto reply(@PathParam("id") final String id, final ReplyRequest req) { return service.replyAsSupport(id, req); }

  @PATCH
  @Path("/tickets/{id}")
  public TicketDto update(@PathParam("id") final String id, final TicketUpdateRequest req) { return service.update(id, req); }
}
