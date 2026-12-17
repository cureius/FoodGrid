package com.foodgrid.pos.dto;

public record DiningTableResponse(
  String id,
  String outletId,
  String tableCode,
  String displayName,
  int capacity,
  String status,
  String floorId,
  Integer posX,
  Integer posY,
  Integer width,
  Integer height,
  Integer rotation,
  String shape
) {}
