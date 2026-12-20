package com.foodgrid.support.dto;

import java.util.List;
import java.util.Map;

/** Request/response shapes for the support desk. Dates are ISO-8601 strings. */
public final class SupportDtos {
  private SupportDtos() {}

  public record TicketCreateRequest(String subject, String description, String category, String priority,
                                    String outletId, String pageUrl, String context) {}

  /** {@code internal} true = a platform-only note (never shown to or emailed to the customer). {@code setStatus} optional. */
  public record ReplyRequest(String body, Boolean internal, String setStatus) {}

  public record TicketUpdateRequest(String status, String priority, Boolean assignToMe, Boolean unassign) {}

  public record MessageDto(String id, String authorType, String authorName, String body, boolean internal, String createdAt) {}

  /** {@code unread} is relative to whoever is asking. {@code messages} is null in list responses. */
  public record TicketDto(String id, long ticketNo, String subject, String description, String category, String priority,
                          String status, String requesterName, String requesterEmail, String requesterRole,
                          String tenantId, String tenantName, String outletId, String outletName,
                          String assignedToId, String assignedToName, String pageUrl, String context,
                          String createdAt, String updatedAt, String lastActivityAt, String firstResponseAt,
                          String resolvedAt, boolean unread, List<MessageDto> messages) {}

  public record UnreadCount(long unread) {}

  public record SupportSummary(Map<String, Long> byStatus, long active, long unassigned, long urgent, long awaitingSupport) {}
}
