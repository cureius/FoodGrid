package com.foodgrid.support.model;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;

import java.util.Date;

/** One entry in a ticket's conversation: a customer or support reply, a system event, or an internal note. */
@Entity
@Table(name = "support_messages")
public class SupportMessage extends PanacheEntityBase {
  @Id
  @Column(length = 36)
  public String id;

  @Column(name = "ticket_id", nullable = false, length = 36)
  public String ticketId;

  @Column(name = "author_type", nullable = false, length = 20)
  public String authorType; // CUSTOMER | SUPPORT | SYSTEM

  @Column(name = "author_id", length = 36)
  public String authorId;

  @Column(name = "author_name", nullable = false, length = 120)
  public String authorName;

  @Lob
  @Column(nullable = false)
  public String body;

  /** Internal notes are visible to the platform team only. */
  @Column(name = "internal_note", nullable = false)
  public boolean internalNote = false;

  @Temporal(TemporalType.TIMESTAMP)
  @Column(name = "created_at")
  public Date createdAt;
}
