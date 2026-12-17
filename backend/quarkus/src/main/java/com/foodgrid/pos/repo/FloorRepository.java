package com.foodgrid.pos.repo;

import com.foodgrid.pos.model.Floor;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

import java.util.List;
import java.util.Optional;

@ApplicationScoped
public class FloorRepository implements PanacheRepositoryBase<Floor, String> {
  public List<Floor> listByOutlet(String outletId) {
    return list("outletId = ?1 order by sortOrder, createdAt", outletId);
  }

  public Optional<Floor> findByIdAndOutlet(String id, String outletId) {
    return find("id = ?1 and outletId = ?2", id, outletId).firstResultOptional();
  }
}
