package com.foodgrid.auth.model;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;

@Entity
@Table(name = "outlets")
public class Outlet extends PanacheEntityBase {
  @Id
  @Column(length = 36)
  public String id;

  @Column(name = "owner_id", nullable = false, length = 36)
  public String ownerId;

  @Column(name = "client_id", length = 36)
  public String clientId;

  @Column(nullable = false, length = 120)
  public String name;

  @Column(nullable = false, length = 64)
  public String timezone;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false)
  public Status status;

  @Enumerated(EnumType.STRING)
  @Column(name = "service_mode", nullable = false, length = 20)
  public ServiceMode serviceMode = ServiceMode.CAFE;

  /** Kitchen order tickets: dine-in orders are sent to the kitchen and a KOT is printed on order. */
  @Column(name = "kot_enabled", nullable = false)
  public boolean kotEnabled = false;

  /** Page staff land on right after signing in at this outlet. */
  @Enumerated(EnumType.STRING)
  @Column(name = "default_staff_page", nullable = false, length = 30)
  public DefaultStaffPage defaultStaffPage = DefaultStaffPage.DASHBOARD;

  /** Staff-app pages an outlet can pick as its landing page (the frontend maps each to a route). */
  public enum DefaultStaffPage {
    DASHBOARD,
    POS,
    ORDERS,
    NEW_ORDER,
    TABLES,
    HISTORY,
    INVENTORY
  }

  /** How the outlet serves guests; drives POS flows (counter-first vs table-first). */
  public enum ServiceMode {
    QSR,
    CAFE,
    FINE_DINE
  }

  public enum Status {
    ACTIVE,
    INACTIVE
  }
}
