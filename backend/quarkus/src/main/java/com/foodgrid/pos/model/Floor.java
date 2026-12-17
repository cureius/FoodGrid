package com.foodgrid.pos.model;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;

import java.util.Date;

/** A floor (or area) of an outlet with its drawn structure; tables are placed on it via DiningTable.floorId. */
@Entity
@Table(name = "floors")
public class Floor extends PanacheEntityBase {
  @Id
  @Column(length = 36)
  public String id;

  @Column(name = "outlet_id", nullable = false, length = 36)
  public String outletId;

  @Column(nullable = false, length = 120)
  public String name;

  @Column(name = "sort_order", nullable = false)
  public int sortOrder;

  @Column(nullable = false)
  public int width;

  @Column(nullable = false)
  public int height;

  /** Editor-owned JSON: {"walls":[{"id","x1","y1","x2","y2"}]} */
  @Lob
  @Column(name = "layout_json")
  public String layoutJson;

  @Temporal(TemporalType.TIMESTAMP)
  @Column(name = "created_at")
  public Date createdAt;

  @Temporal(TemporalType.TIMESTAMP)
  @Column(name = "updated_at")
  public Date updatedAt;
}
