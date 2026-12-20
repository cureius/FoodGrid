package com.foodgrid.support.service;

import com.foodgrid.auth.model.Employee;
import com.foodgrid.common.audit.AuditLogService;
import com.foodgrid.common.exception.ValidationException;
import com.foodgrid.common.security.PlatformGuard;
import com.foodgrid.common.security.PlatformGuard.PlatformUser;
import com.foodgrid.common.security.TenantGuards;
import com.foodgrid.common.util.Ids;
import com.foodgrid.support.dto.SupportDtos.*;
import com.foodgrid.support.model.SupportMessage;
import com.foodgrid.support.model.SupportTicket;
import com.foodgrid.support.repo.SupportMessageRepository;
import com.foodgrid.support.repo.SupportTicketRepository;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.ForbiddenException;
import jakarta.ws.rs.NotFoundException;
import org.eclipse.microprofile.jwt.JsonWebToken;

import java.util.*;

/**
 * Support desk logic. Two audiences:
 *  - customers (restaurant owners and POS staff): see and reply to their own tenant's tickets only;
 *  - the platform team: see everything, assign, change status/priority, reply, and add internal notes.
 */
@ApplicationScoped
public class SupportService {

  private static final int MAX_SUBJECT = 200;
  private static final int MAX_BODY = 8000;

  @Inject SupportTicketRepository tickets;
  @Inject SupportMessageRepository messages;
  @Inject SupportMapper mapper;
  @Inject SupportNotifier notifier;
  @Inject TenantGuards tenantGuards;
  @Inject PlatformGuard platform;
  @Inject JsonWebToken jwt;
  @Inject AuditLogService audit;

  // ------------------------------------------------------------------ customer side

  /** Who is calling, from the signed token. Staff tickets are private to the person; owners see their whole tenant. */
  private record Caller(String id, String type, String name, String email, String role, String tenantId, String outletId) {
    boolean isOwner() { return "CLIENT_ADMIN".equals(type); }
  }

  private Caller caller() {
    if (platform.isPlatformAdmin()) throw new ForbiddenException("Use the platform support inbox");
    final String tenant = tenantGuards.requireTenant();
    final String sub = jwt.getSubject();
    final Object ptype = jwt.getClaim("principalType");
    final Object nameClaim = jwt.getClaim("displayName");
    final Object outlet = jwt.getClaim("outletId");
    final String name = nameClaim == null ? "User" : nameClaim.toString();
    final String outletId = outlet == null ? null : outlet.toString();
    if (ptype != null && "EMPLOYEE".equalsIgnoreCase(ptype.toString())) {
      final Employee e = Employee.findById(sub);
      return new Caller(sub, "EMPLOYEE", name, e == null ? null : e.email, "POS_USER", tenant, outletId);
    }
    if (ptype != null && "ADMIN".equalsIgnoreCase(ptype.toString())) {
      final Object email = jwt.getClaim("email");
      return new Caller(sub, "CLIENT_ADMIN", name, email == null ? null : email.toString(), "CLIENT_ADMIN", tenant, outletId);
    }
    throw new ForbiddenException("Not allowed");
  }

  @Transactional
  public TicketDto create(final TicketCreateRequest req) {
    final Caller c = caller();
    final String subject = clean(req == null ? null : req.subject());
    final String description = clean(req == null ? null : req.description());
    if (subject.isEmpty()) throw ValidationException.missingField("subject");
    if (subject.length() > MAX_SUBJECT) throw ValidationException.invalidInput("Subject is too long (max " + MAX_SUBJECT + " characters)");
    if (description.isEmpty()) throw ValidationException.missingField("description");
    if (description.length() > MAX_BODY) throw ValidationException.invalidInput("Description is too long");

    final Date now = new Date();
    final SupportTicket t = new SupportTicket();
    t.id = Ids.uuid();
    t.ticketNo = tickets.nextTicketNo();
    t.tenantId = c.tenantId();
    t.outletId = blankToNull(req.outletId()) != null ? req.outletId() : c.outletId();
    t.requesterId = c.id();
    t.requesterType = c.type();
    t.requesterName = c.name();
    t.requesterEmail = c.email();
    t.requesterRole = c.role();
    t.subject = subject;
    t.description = description;
    t.category = parse(SupportTicket.Category.class, req.category(), SupportTicket.Category.OTHER);
    t.priority = parse(SupportTicket.Priority.class, req.priority(), SupportTicket.Priority.NORMAL);
    t.status = SupportTicket.Status.OPEN;
    t.pageUrl = trunc(blankToNull(req.pageUrl()), 500);
    t.contextJson = trunc(blankToNull(req.context()), 4000);
    t.supportUnread = true;
    t.requesterUnread = false;
    t.createdAt = now;
    t.updatedAt = now;
    t.lastActivityAt = now;
    tickets.persist(t);

    addMessage(t, "CUSTOMER", c.id(), c.name(), description, false, now);
    audit.record("SUPPORT_TICKET_CREATED", t.outletId, "SupportTicket", t.id, "#" + t.ticketNo);
    notifier.newTicket(t, mapper.tenantName(t.tenantId));
    return mapper.ticket(t, false, null);
  }

  public List<TicketDto> listMine(final String status) {
    final Caller c = caller();
    final SupportTicket.Status st = parse(SupportTicket.Status.class, status, null);
    return mapper.tickets(tickets.listForTenant(c.tenantId(), c.isOwner() ? null : c.id(), st), false);
  }

  public UnreadCount unreadMine() {
    final Caller c = caller();
    if (c.isOwner()) {
      return new UnreadCount(tickets.count("tenantId = ?1 and requesterUnread = true", c.tenantId()));
    }
    return new UnreadCount(tickets.countUnreadForRequester(c.tenantId(), c.id()));
  }

  /** Opening a ticket clears the customer's unread marker. */
  @Transactional
  public TicketDto getMine(final String id) {
    final Caller c = caller();
    final SupportTicket t = requireVisible(id, c);
    if (t.requesterUnread) { t.requesterUnread = false; }
    return mapper.ticket(t, false, messages.listForTicket(t.id, false).stream().map(mapper::message).toList());
  }

  @Transactional
  public TicketDto replyMine(final String id, final ReplyRequest req) {
    final Caller c = caller();
    final SupportTicket t = requireVisible(id, c);
    final String body = clean(req == null ? null : req.body());
    if (body.isEmpty()) throw ValidationException.missingField("body");
    if (body.length() > MAX_BODY) throw ValidationException.invalidInput("Reply is too long");
    if (t.status == SupportTicket.Status.CLOSED) throw ValidationException.invalidInput("This ticket is closed. Please open a new one.");

    final Date now = new Date();
    addMessage(t, "CUSTOMER", c.id(), c.name(), body, false, now);
    // A customer reply re-opens a resolved ticket and takes it out of "waiting on customer".
    if (t.status == SupportTicket.Status.RESOLVED || t.status == SupportTicket.Status.WAITING_ON_CUSTOMER) {
      t.status = t.status == SupportTicket.Status.RESOLVED ? SupportTicket.Status.OPEN : SupportTicket.Status.IN_PROGRESS;
      t.resolvedAt = null;
    }
    t.supportUnread = true;
    t.lastActivityAt = now;
    t.updatedAt = now;
    notifier.customerReplied(t, c.name(), body);
    return mapper.ticket(t, false, messages.listForTicket(t.id, false).stream().map(mapper::message).toList());
  }

  /** Customer closes their own ticket ("this is sorted"). */
  @Transactional
  public TicketDto closeMine(final String id) {
    final Caller c = caller();
    final SupportTicket t = requireVisible(id, c);
    if (t.status != SupportTicket.Status.CLOSED) {
      changeStatus(t, SupportTicket.Status.CLOSED, "SYSTEM", null, c.name() + " closed this ticket", new Date());
      t.supportUnread = true;
    }
    return mapper.ticket(t, false, messages.listForTicket(t.id, false).stream().map(mapper::message).toList());
  }

  private SupportTicket requireVisible(final String id, final Caller c) {
    final SupportTicket t = tickets.findById(id);
    // Same answer for "missing" and "someone else's" so ids can't be probed across tenants.
    if (t == null || !t.tenantId.equals(c.tenantId()) || (!c.isOwner() && !t.requesterId.equals(c.id()))) {
      throw new NotFoundException("Ticket not found");
    }
    return t;
  }

  // ------------------------------------------------------------------ platform side

  public List<TicketDto> search(final String status, final String priority, final String category, final String tenantId,
                                final String assignee, final boolean unreadOnly, final String q) {
    platform.require();
    final PlatformUser me = platform.require();
    List<SupportTicket.Status> statuses = null;
    if (status != null && !status.isBlank()) {
      if ("ACTIVE".equalsIgnoreCase(status)) {
        statuses = List.of(SupportTicket.Status.OPEN, SupportTicket.Status.IN_PROGRESS, SupportTicket.Status.WAITING_ON_CUSTOMER);
      } else {
        statuses = List.of(parse(SupportTicket.Status.class, status, SupportTicket.Status.OPEN));
      }
    }
    final boolean unassigned = "UNASSIGNED".equalsIgnoreCase(assignee);
    final String assignedTo = "ME".equalsIgnoreCase(assignee) ? me.id() : null;
    final List<SupportTicket> found = tickets.search(statuses, parse(SupportTicket.Priority.class, priority, null),
      parse(SupportTicket.Category.class, category, null), tenantId, assignedTo, unassigned, unreadOnly, q);
    final List<SupportTicket> sorted = new ArrayList<>(found);
    sorted.sort(Comparator.comparingInt((SupportTicket t) -> -t.priority.ordinal())
      .thenComparing((SupportTicket t) -> t.lastActivityAt, Comparator.nullsLast(Comparator.reverseOrder())));
    return mapper.tickets(sorted, true);
  }

  public SupportSummary summary() {
    platform.require();
    final Map<SupportTicket.Status, Long> by = tickets.countByStatus();
    final Map<String, Long> out = new LinkedHashMap<>();
    for (final SupportTicket.Status s : SupportTicket.Status.values()) out.put(s.name(), by.getOrDefault(s, 0L));
    final long active = out.get("OPEN") + out.get("IN_PROGRESS") + out.get("WAITING_ON_CUSTOMER");
    final List<SupportTicket.Status> act = List.of(SupportTicket.Status.OPEN, SupportTicket.Status.IN_PROGRESS, SupportTicket.Status.WAITING_ON_CUSTOMER);
    return new SupportSummary(out, active,
      tickets.count("status in ?1 and assignedToId is null", act),
      tickets.count("status in ?1 and priority = ?2", act, SupportTicket.Priority.URGENT),
      tickets.count("supportUnread = true and status in ?1", act));
  }

  public UnreadCount unreadSupport() {
    platform.require();
    return new UnreadCount(tickets.count("supportUnread = true and status <> ?1", SupportTicket.Status.CLOSED));
  }

  @Transactional
  public TicketDto getForSupport(final String id) {
    platform.require();
    final SupportTicket t = require(id);
    t.supportUnread = false;
    return mapper.ticket(t, true, messages.listForTicket(t.id, true).stream().map(mapper::message).toList());
  }

  @Transactional
  public TicketDto replyAsSupport(final String id, final ReplyRequest req) {
    final PlatformUser me = platform.require();
    final SupportTicket t = require(id);
    final String body = clean(req == null ? null : req.body());
    if (body.isEmpty()) throw ValidationException.missingField("body");
    if (body.length() > MAX_BODY) throw ValidationException.invalidInput("Reply is too long");
    final boolean internal = Boolean.TRUE.equals(req.internal());
    final Date now = new Date();

    addMessage(t, "SUPPORT", me.id(), me.name(), body, internal, now);
    t.supportUnread = false;
    t.updatedAt = now;
    if (!internal) {
      t.lastActivityAt = now;
      t.requesterUnread = true;
      if (t.firstResponseAt == null) t.firstResponseAt = now;
      if (t.assignedToId == null) { t.assignedToId = me.id(); t.assignedToName = me.name(); }
      // Replying to a fresh ticket moves it forward unless the agent chose a status.
      if (t.status == SupportTicket.Status.OPEN && (req.setStatus() == null || req.setStatus().isBlank())) {
        t.status = SupportTicket.Status.IN_PROGRESS;
      }
    }
    if (req.setStatus() != null && !req.setStatus().isBlank()) {
      final SupportTicket.Status next = parse(SupportTicket.Status.class, req.setStatus(), t.status);
      if (next != t.status) changeStatus(t, next, "SYSTEM", me.id(), "Status changed to " + label(next), now, !internal);
    }
    if (!internal) notifier.supportReplied(t, body);
    audit.record(internal ? "SUPPORT_NOTE_ADDED" : "SUPPORT_REPLIED", t.outletId, "SupportTicket", t.id, "#" + t.ticketNo);
    return mapper.ticket(t, true, messages.listForTicket(t.id, true).stream().map(mapper::message).toList());
  }

  @Transactional
  public TicketDto update(final String id, final TicketUpdateRequest req) {
    final PlatformUser me = platform.require();
    final SupportTicket t = require(id);
    final Date now = new Date();
    if (req.priority() != null && !req.priority().isBlank()) {
      final SupportTicket.Priority p = parse(SupportTicket.Priority.class, req.priority(), t.priority);
      if (p != t.priority) {
        t.priority = p;
        addMessage(t, "SYSTEM", me.id(), me.name(), "Priority set to " + p.name().toLowerCase(), true, now);
      }
    }
    if (Boolean.TRUE.equals(req.assignToMe())) {
      t.assignedToId = me.id();
      t.assignedToName = me.name();
      addMessage(t, "SYSTEM", me.id(), me.name(), me.name() + " took this ticket", true, now);
      if (t.status == SupportTicket.Status.OPEN) t.status = SupportTicket.Status.IN_PROGRESS;
    } else if (Boolean.TRUE.equals(req.unassign())) {
      t.assignedToId = null;
      t.assignedToName = null;
    }
    if (req.status() != null && !req.status().isBlank()) {
      final SupportTicket.Status next = parse(SupportTicket.Status.class, req.status(), t.status);
      if (next != t.status) changeStatus(t, next, "SYSTEM", me.id(), "Status changed to " + label(next), now, true);
    }
    t.supportUnread = false;
    t.updatedAt = now;
    audit.record("SUPPORT_TICKET_UPDATED", t.outletId, "SupportTicket", t.id, "#" + t.ticketNo);
    return mapper.ticket(t, true, messages.listForTicket(t.id, true).stream().map(mapper::message).toList());
  }

  // ------------------------------------------------------------------ shared

  private SupportTicket require(final String id) {
    final SupportTicket t = tickets.findById(id);
    if (t == null) throw new NotFoundException("Ticket not found");
    return t;
  }

  private void changeStatus(final SupportTicket t, final SupportTicket.Status next, final String authorType, final String authorId,
                            final String text, final Date now) {
    changeStatus(t, next, authorType, authorId, text, now, false);
  }

  /** Applies a status change, records it in the thread and (optionally) tells the customer. */
  private void changeStatus(final SupportTicket t, final SupportTicket.Status next, final String authorType, final String authorId,
                            final String text, final Date now, final boolean tellCustomer) {
    t.status = next;
    t.updatedAt = now;
    t.lastActivityAt = now;
    if (next == SupportTicket.Status.RESOLVED || next == SupportTicket.Status.CLOSED) {
      if (t.resolvedAt == null) t.resolvedAt = now;
    } else {
      t.resolvedAt = null;
    }
    // Visible to the customer: they should see the history of their ticket moving.
    addMessage(t, authorType, authorId, "FoodGrid Support", text, false, now);
    if (tellCustomer) {
      t.requesterUnread = true;
      notifier.statusChanged(t, label(next));
    }
  }

  private void addMessage(final SupportTicket t, final String authorType, final String authorId, final String authorName,
                          final String body, final boolean internal, final Date at) {
    final SupportMessage m = new SupportMessage();
    m.id = Ids.uuid();
    m.ticketId = t.id;
    m.authorType = authorType;
    m.authorId = authorId;
    m.authorName = authorName;
    m.body = body;
    m.internalNote = internal;
    m.createdAt = at;
    messages.persist(m);
  }

  static String label(final SupportTicket.Status s) {
    return switch (s) {
      case OPEN -> "Open";
      case IN_PROGRESS -> "In progress";
      case WAITING_ON_CUSTOMER -> "Waiting on you";
      case RESOLVED -> "Resolved";
      case CLOSED -> "Closed";
    };
  }

  private static <E extends Enum<E>> E parse(final Class<E> type, final String v, final E fallback) {
    if (v == null || v.isBlank()) return fallback;
    try {
      return Enum.valueOf(type, v.trim().toUpperCase());
    } catch (final IllegalArgumentException e) {
      throw ValidationException.invalidInput("Invalid " + type.getSimpleName().toLowerCase() + ": " + v);
    }
  }

  private static String clean(final String s) { return s == null ? "" : s.trim(); }
  private static String blankToNull(final String s) { return s == null || s.isBlank() ? null : s.trim(); }
  private static String trunc(final String s, final int max) { return s == null || s.length() <= max ? s : s.substring(0, max); }
}
