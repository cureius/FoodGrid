package com.foodgrid.pos.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.foodgrid.common.util.Ids;
import com.foodgrid.pos.dto.DiningTableResponse;
import com.foodgrid.pos.dto.FloorDto.*;
import com.foodgrid.pos.model.DiningTable;
import com.foodgrid.pos.model.Floor;
import com.foodgrid.pos.repo.DiningTableRepository;
import com.foodgrid.pos.repo.FloorRepository;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.NotFoundException;
import org.eclipse.microprofile.jwt.JsonWebToken;

import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Floors of an outlet and the placement of tables on them (the floor-plan editor's backend). */
@ApplicationScoped
public class FloorAdminService {
  private static final int MIN_SIZE = 400;
  private static final int MAX_SIZE = 4000;
  private static final int MAX_LAYOUT_BYTES = 200_000;
  private static final Set<String> SHAPES = Set.of("RECT", "SQUARE", "ROUND");

  @Inject FloorRepository floorRepository;
  @Inject DiningTableRepository tableRepository;
  @Inject SecurityIdentity identity;
  @Inject JsonWebToken jwt;
  @Inject ObjectMapper mapper;

  public List<FloorResponse> list(String outletId) {
    enforceOutlet(outletId);
    return floorRepository.listByOutlet(outletId).stream().map(FloorAdminService::toResponse).toList();
  }

  @Transactional
  public FloorResponse create(String outletId, FloorUpsertRequest req) {
    enforceOutlet(outletId);
    final Floor f = new Floor();
    f.id = Ids.uuid();
    f.outletId = outletId;
    f.name = req.name().trim();
    f.sortOrder = req.sortOrder() != null ? req.sortOrder() : (int) floorRepository.count("outletId", outletId);
    f.width = clampSize(req.width(), 1200);
    f.height = clampSize(req.height(), 800);
    f.layoutJson = "{\"walls\":[]}";
    f.createdAt = Date.from(Instant.now());
    f.updatedAt = f.createdAt;
    floorRepository.persist(f);
    return toResponse(f);
  }

  @Transactional
  public FloorResponse update(String outletId, String floorId, FloorUpsertRequest req) {
    enforceOutlet(outletId);
    final Floor f = floor(outletId, floorId);
    f.name = req.name().trim();
    if (req.width() != null) f.width = clampSize(req.width(), f.width);
    if (req.height() != null) f.height = clampSize(req.height(), f.height);
    if (req.sortOrder() != null) f.sortOrder = req.sortOrder();
    f.updatedAt = Date.from(Instant.now());
    floorRepository.persist(f);
    return toResponse(f);
  }

  /** Deleting a floor does not delete its tables: they go back to "unplaced". */
  @Transactional
  public void delete(String outletId, String floorId) {
    enforceOutlet(outletId);
    final Floor f = floor(outletId, floorId);
    for (final DiningTable t : tableRepository.list("outletId = ?1 and floorId = ?2", outletId, floorId)) {
      unplace(t);
      tableRepository.persist(t);
    }
    floorRepository.delete(f);
  }

  /**
   * Saves the drawn structure of a floor and the placement of tables in one transaction.
   * Tables currently on this floor that are not in the request are unplaced, so the editor's state is the truth.
   */
  @Transactional
  public List<DiningTableResponse> saveLayout(String outletId, String floorId, FloorLayoutRequest req) {
    enforceOutlet(outletId);
    final Floor f = floor(outletId, floorId);

    if (req.layoutJson() != null) {
      if (req.layoutJson().length() > MAX_LAYOUT_BYTES) throw new BadRequestException("Layout is too large");
      try {
        mapper.readTree(req.layoutJson());
      } catch (final Exception e) {
        throw new BadRequestException("Layout is not valid JSON");
      }
      f.layoutJson = req.layoutJson();
    }
    if (req.width() != null) f.width = clampSize(req.width(), f.width);
    if (req.height() != null) f.height = clampSize(req.height(), f.height);
    f.updatedAt = Date.from(Instant.now());
    floorRepository.persist(f);

    final Map<String, DiningTable> byId = tableRepository.listByOutlet(outletId).stream()
      .collect(Collectors.toMap(t -> t.id, Function.identity()));
    final Set<String> kept = new java.util.HashSet<>();

    for (final TablePlacement p : req.tables() == null ? List.<TablePlacement>of() : req.tables()) {
      final DiningTable t = byId.get(p.tableId());
      if (t == null) throw new NotFoundException("Table not found: " + p.tableId());
      if (p.floorId() != null && !p.floorId().equals(floorId)) {
        throw new BadRequestException("A table can only be placed on the floor being saved");
      }
      if (p.floorId() == null || p.x() == null || p.y() == null) {
        unplace(t);
      } else {
        t.floorId = floorId;
        t.posX = clamp(p.x(), 0, f.width);
        t.posY = clamp(p.y(), 0, f.height);
        t.width = clamp(p.width() == null ? 90 : p.width(), 30, 400);
        t.height = clamp(p.height() == null ? 90 : p.height(), 30, 400);
        t.rotation = p.rotation() == null ? 0 : ((p.rotation() % 360) + 360) % 360;
        t.shape = p.shape() != null && SHAPES.contains(p.shape()) ? p.shape() : "RECT";
        if (p.capacity() != null) t.capacity = clamp(p.capacity(), 1, 30);
        kept.add(t.id);
      }
      t.updatedAt = Date.from(Instant.now());
      tableRepository.persist(t);
    }

    for (final DiningTable t : byId.values()) {
      if (floorId.equals(t.floorId) && !kept.contains(t.id)) {
        unplace(t);
        t.updatedAt = Date.from(Instant.now());
        tableRepository.persist(t);
      }
    }

    return tableRepository.listByOutlet(outletId).stream().map(TableAdminService::toResponse).toList();
  }

  private Floor floor(String outletId, String floorId) {
    return floorRepository.findByIdAndOutlet(floorId, outletId).orElseThrow(() -> new NotFoundException("Floor not found"));
  }

  private static void unplace(DiningTable t) {
    t.floorId = null;
    t.posX = null;
    t.posY = null;
    t.width = null;
    t.height = null;
    t.rotation = 0;
  }

  private static int clampSize(Integer v, int fallback) {
    return clamp(v == null ? fallback : v, MIN_SIZE, MAX_SIZE);
  }

  private static int clamp(int v, int lo, int hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  private static FloorResponse toResponse(Floor f) {
    return new FloorResponse(f.id, f.outletId, f.name, f.sortOrder, f.width, f.height, f.layoutJson);
  }

  private void enforceOutlet(String outletId) {
    final String tokenOutletId = claim("outletId");
    if (tokenOutletId != null && !tokenOutletId.equals(outletId)) {
      throw new BadRequestException("Not allowed for this outlet");
    }
  }

  private String claim(String name) {
    if (jwt != null) {
      try {
        final Object c = jwt.getClaim(name);
        if (c != null && !c.toString().isBlank()) return c.toString();
      } catch (final Exception ignored) { }
    }
    final Object v = identity.getAttributes().get(name);
    return v == null ? null : v.toString();
  }
}
