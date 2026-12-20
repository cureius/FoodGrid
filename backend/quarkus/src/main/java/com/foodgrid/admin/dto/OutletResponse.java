package com.foodgrid.admin.dto;

public record OutletResponse(String id, String ownerId, String name, String timezone, String status, String serviceMode, boolean kotEnabled, String defaultStaffPage) {}

