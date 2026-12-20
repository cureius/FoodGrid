package com.foodgrid.support.service;

import com.foodgrid.admin.model.Client;
import com.foodgrid.auth.model.Outlet;
import com.foodgrid.support.dto.SupportDtos.MessageDto;
import com.foodgrid.support.dto.SupportDtos.TicketDto;
import com.foodgrid.support.model.SupportMessage;
import com.foodgrid.support.model.SupportTicket;
import jakarta.enterprise.context.ApplicationScoped;

import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Entity -> DTO mapping with small per-call name caches (tenant and outlet names). */
@ApplicationScoped
public class SupportMapper {

  public static String iso(final Date d) { return d == null ? null : d.toInstant().toString(); }

  public MessageDto message(final SupportMessage m) {
    return new MessageDto(m.id, m.authorType, m.authorName, m.body, m.internalNote, iso(m.createdAt));
  }

  /** Maps tickets for one response. {@code supportView} chooses which unread marker applies. */
  public List<TicketDto> tickets(final List<SupportTicket> list, final boolean supportView) {
    final Names names = new Names();
    return list.stream().map(t -> ticket(t, supportView, null, names)).toList();
  }

  public TicketDto ticket(final SupportTicket t, final boolean supportView, final List<MessageDto> messages) {
    return ticket(t, supportView, messages, new Names());
  }

  private TicketDto ticket(final SupportTicket t, final boolean supportView, final List<MessageDto> messages, final Names n) {
    return new TicketDto(t.id, t.ticketNo, t.subject, t.description, t.category.name(), t.priority.name(), t.status.name(),
      t.requesterName, t.requesterEmail, t.requesterRole, t.tenantId, n.tenant(t.tenantId), t.outletId, n.outlet(t.outletId),
      t.assignedToId, t.assignedToName, t.pageUrl, t.contextJson, iso(t.createdAt), iso(t.updatedAt), iso(t.lastActivityAt),
      iso(t.firstResponseAt), iso(t.resolvedAt), supportView ? t.supportUnread : t.requesterUnread, messages);
  }

  public String tenantName(final String tenantId) { return new Names().tenant(tenantId); }

  private static final class Names {
    private final Map<String, String> tenants = new HashMap<>();
    private final Map<String, String> outlets = new HashMap<>();

    String tenant(final String id) {
      if (id == null) return null;
      return tenants.computeIfAbsent(id, k -> {
        final Client c = Client.findById(k);
        return c == null ? null : c.name;
      });
    }

    String outlet(final String id) {
      if (id == null) return null;
      return outlets.computeIfAbsent(id, k -> {
        final Outlet o = Outlet.findById(k);
        return o == null ? null : o.name;
      });
    }
  }
}
