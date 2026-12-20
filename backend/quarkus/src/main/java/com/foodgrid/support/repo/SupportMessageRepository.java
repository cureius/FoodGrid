package com.foodgrid.support.repo;

import com.foodgrid.support.model.SupportMessage;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

import java.util.List;

@ApplicationScoped
public class SupportMessageRepository implements PanacheRepositoryBase<SupportMessage, String> {

  /** Oldest first. {@code includeInternal} false is what customers get. */
  public List<SupportMessage> listForTicket(final String ticketId, final boolean includeInternal) {
    return includeInternal
      ? list("ticketId = ?1 order by createdAt, id", ticketId)
      : list("ticketId = ?1 and internalNote = false order by createdAt, id", ticketId);
  }
}
