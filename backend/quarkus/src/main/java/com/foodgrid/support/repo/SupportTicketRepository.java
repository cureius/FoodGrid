package com.foodgrid.support.repo;

import com.foodgrid.support.model.SupportTicket;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

@ApplicationScoped
public class SupportTicketRepository implements PanacheRepositoryBase<SupportTicket, String> {

  /** Next human-friendly ticket number. The unique index guards against two creators racing. */
  public long nextTicketNo() {
    final Long max = getEntityManager()
      .createQuery("select max(t.ticketNo) from SupportTicket t", Long.class)
      .getSingleResult();
    return (max == null ? 1000L : max) + 1;
  }

  /** Tickets for one tenant; {@code requesterId} narrows to one person's own tickets (null = the whole tenant). */
  public List<SupportTicket> listForTenant(final String tenantId, final String requesterId, final SupportTicket.Status status) {
    final StringBuilder q = new StringBuilder("tenantId = :tenant");
    final Map<String, Object> p = new HashMap<>();
    p.put("tenant", tenantId);
    if (requesterId != null) { q.append(" and requesterId = :req"); p.put("req", requesterId); }
    if (status != null) { q.append(" and status = :st"); p.put("st", status); }
    q.append(" order by lastActivityAt desc");
    return find(q.toString(), p).page(0, 200).list();
  }

  public long countUnreadForRequester(final String tenantId, final String requesterId) {
    return count("tenantId = ?1 and requesterId = ?2 and requesterUnread = true", tenantId, requesterId);
  }

  /** Platform-wide search. Every filter is optional. */
  public List<SupportTicket> search(final List<SupportTicket.Status> statuses, final SupportTicket.Priority priority,
                                    final SupportTicket.Category category, final String tenantId, final String assignedToId,
                                    final boolean unassignedOnly, final boolean unreadOnly, final String text) {
    final StringBuilder q = new StringBuilder("1 = 1");
    final Map<String, Object> p = new HashMap<>();
    if (statuses != null && !statuses.isEmpty()) { q.append(" and status in :sts"); p.put("sts", statuses); }
    if (priority != null) { q.append(" and priority = :pr"); p.put("pr", priority); }
    if (category != null) { q.append(" and category = :cat"); p.put("cat", category); }
    if (tenantId != null && !tenantId.isBlank()) { q.append(" and tenantId = :tn"); p.put("tn", tenantId); }
    if (assignedToId != null) { q.append(" and assignedToId = :as"); p.put("as", assignedToId); }
    if (unassignedOnly) q.append(" and assignedToId is null");
    if (unreadOnly) q.append(" and supportUnread = true");
    if (text != null && !text.isBlank()) {
      q.append(" and (lower(subject) like :tx or lower(requesterName) like :tx or lower(description) like :tx or str(ticketNo) like :tx)");
      p.put("tx", "%" + text.trim().toLowerCase().replace("#", "") + "%");
    }
    q.append(" order by lastActivityAt desc"); // the service re-sorts by priority
    return find(q.toString(), p).page(0, 300).list();
  }

  public Map<SupportTicket.Status, Long> countByStatus() {
    final Map<SupportTicket.Status, Long> out = new HashMap<>();
    final List<Object[]> rows = getEntityManager()
      .createQuery("select t.status, count(t) from SupportTicket t group by t.status", Object[].class)
      .getResultList();
    for (final Object[] r : rows) out.put((SupportTicket.Status) r[0], (Long) r[1]);
    return out;
  }
}
