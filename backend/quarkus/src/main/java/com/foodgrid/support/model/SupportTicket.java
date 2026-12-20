package com.foodgrid.support.model;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;

import java.util.Date;

/** A support request raised by a restaurant owner or POS staff member and handled by the platform team. */
@Entity
@Table(name = "support_tickets")
public class SupportTicket extends PanacheEntityBase {
  @Id
  @Column(length = 36)
  public String id;

  /** Human-friendly number shown in the UI and emails (#1042). */
  @Column(name = "ticket_no", nullable = false, unique = true)
  public long ticketNo;

  @Column(name = "tenant_id", nullable = false, length = 36)
  public String tenantId;

  @Column(name = "outlet_id", length = 36)
  public String outletId;

  @Column(name = "requester_id", nullable = false, length = 36)
  public String requesterId;

  @Column(name = "requester_type", nullable = false, length = 20)
  public String requesterType; // EMPLOYEE | CLIENT_ADMIN

  @Column(name = "requester_name", nullable = false, length = 120)
  public String requesterName;

  @Column(name = "requester_email", length = 190)
  public String requesterEmail;

  @Column(name = "requester_role", length = 40)
  public String requesterRole;

  @Column(nullable = false, length = 200)
  public String subject;

  @Lob
  @Column(nullable = false)
  public String description;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 30)
  public Category category = Category.OTHER;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 20)
  public Priority priority = Priority.NORMAL;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 30)
  public Status status = Status.OPEN;

  @Column(name = "assigned_to_id", length = 36)
  public String assignedToId;

  @Column(name = "assigned_to_name", length = 120)
  public String assignedToName;

  @Column(name = "page_url", length = 500)
  public String pageUrl;

  @Lob
  @Column(name = "context_json")
  public String contextJson;

  /** The customer has an update (reply / status change) they have not opened yet. */
  @Column(name = "requester_unread", nullable = false)
  public boolean requesterUnread = false;

  /** The platform team has something new (new ticket / customer reply) they have not opened yet. */
  @Column(name = "support_unread", nullable = false)
  public boolean supportUnread = true;

  @Temporal(TemporalType.TIMESTAMP)
  @Column(name = "created_at")
  public Date createdAt;

  @Temporal(TemporalType.TIMESTAMP)
  @Column(name = "updated_at")
  public Date updatedAt;

  @Temporal(TemporalType.TIMESTAMP)
  @Column(name = "last_activity_at")
  public Date lastActivityAt;

  @Temporal(TemporalType.TIMESTAMP)
  @Column(name = "first_response_at")
  public Date firstResponseAt;

  @Temporal(TemporalType.TIMESTAMP)
  @Column(name = "resolved_at")
  public Date resolvedAt;

  public enum Category { BUG, BILLING, HOW_TO, FEATURE_REQUEST, PRINTER_HARDWARE, ACCOUNT, OTHER }

  public enum Priority { LOW, NORMAL, HIGH, URGENT }

  public enum Status {
    OPEN, IN_PROGRESS, WAITING_ON_CUSTOMER, RESOLVED, CLOSED;

    public boolean isFinished() { return this == RESOLVED || this == CLOSED; }
  }
}
