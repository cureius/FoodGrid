package com.foodgrid.pos.dto;

import jakarta.validation.constraints.NotBlank;

import java.util.List;

public final class FloorDto {
  private FloorDto() {}

  public record FloorResponse(String id, String outletId, String name, int sortOrder, int width, int height, String layoutJson) {}

  public record FloorUpsertRequest(@NotBlank String name, Integer width, Integer height, Integer sortOrder) {}

  /** Where a table sits on a floor. floorId null = unplaced. */
  public record TablePlacement(
    @NotBlank String tableId,
    String floorId,
    Integer x,
    Integer y,
    Integer width,
    Integer height,
    Integer rotation,
    String shape,
    Integer capacity
  ) {}

  /** Saves the drawn structure of one floor and the placement of tables in one atomic call. */
  public record FloorLayoutRequest(String layoutJson, Integer width, Integer height, List<TablePlacement> tables) {}
}
